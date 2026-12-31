import { HttpException, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type Role } from '@prisma/client';
import type { APIEmbed } from 'discord-api-types/v10';
import { ArmoryEquipmentService } from '../armory/armory-equipment.service';
import { ArmoryLookupService, type ArmoryCharacterDto } from '../armory/armory-lookup.service';
import { CharacterLogService, tracked } from '../characters/character-log.service';
import { formatCharacterName, type CharacterName } from '../characters/character-name';
import { characterPagePath } from '../characters/character-short-links.service';
import { CharactersService } from '../characters/characters.service';
import { GuildAttributesService } from '../characters/guild-attributes.service';
import { ROLE_LABELS } from '../characters/role-labels';
import { siteOrigin } from '../config/site-origin';
import { PrismaService } from '../database/prisma.service';
import { DiscordBotService } from '../discord/discord-bot.service';
import { describeDiscordError } from '../discord/discord-errors';
import { armoryNamespaceFor, armoryRulesetOf, requiresLastName, rolesOfClass } from '../game/games';
import { ProblemsService } from '../problems/problems.service';
import { RealtimeService } from '../realtime/realtime.service';
import { applicationEmbed, threadName } from './application-embed';
import { applicationItems, type ApplicationItem } from './application-equipment';
import {
  ApplicationSettingsService,
  type ApplicationSettingsDto,
  type ChannelTarget,
} from './application-settings.service';

const GUILD_SELECT = {
  id: true,
  name: true,
  gameVersion: true,
  region: true,
  realm: true,
} satisfies Prisma.GuildSelect;
type ApplyGuild = Prisma.GuildGetPayload<{ select: typeof GUILD_SELECT }>;

/** Who applies: the Discord user, with their names (stored with their player, which may be new). */
export interface Applicant {
  discordUserId: string;
  username?: string;
  displayName?: string | null;
}

/** An application as it was typed, checked but not sent yet. */
export interface ApplicationDraft {
  guildId: string;
  applicant: Applicant;
  name: CharacterName;
  primaryRole: Role;
  optionalRole: Role | null;
  referral: string | null;
  /** Written in the form the command opens; null when they left it empty. */
  introduction: string | null;
  isPrivate: boolean;
}

/** `retry`: nothing is wrong with the application itself, so sending it again may work. */
export type SendResult =
  { sent: true; summary: string } | { sent: false; problem: string; retry: boolean };

interface Posted {
  messageId: string;
  threadId: string;
}

const refused = (problem: string, retry = false): SendResult => ({ sent: false, problem, retry });

/** What `ProblemsService` knows the two channels by. */
export const channelProblem = (guildId: string, isPrivate: boolean) =>
  ({
    guildId,
    source: 'APPLICATION',
    id: isPrivate ? 'private' : 'public',
    label: isPrivate ? 'Private applications' : 'Public applications',
    use: isPrivate ? 'application' : 'application-forum',
  }) as const;

/**
 * `/apply`: someone in the guild's Discord applies with a character. `check` says at once what is
 * wrong with what they typed; `send` does it: the armory says what the character is and what it was
 * logged out in, it goes on the guild's roster as theirs (one that is on it already stays as it is),
 * the application is posted with its thread, and the character gets the Applicant tag.
 */
@Injectable()
export class ApplyService {
  private readonly logger = new Logger(ApplyService.name);
  private readonly origin: string;

  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly settings: ApplicationSettingsService,
    private readonly lookup: ArmoryLookupService,
    private readonly equipment: ArmoryEquipmentService,
    private readonly characters: CharactersService,
    private readonly attributes: GuildAttributesService,
    private readonly bot: DiscordBotService,
    private readonly realtime: RealtimeService,
    @Optional() private readonly log?: CharacterLogService,
    @Optional() private readonly problems?: ProblemsService,
  ) {
    this.origin = siteOrigin(config);
  }

  guildOfServer(serverId: string): Promise<ApplyGuild | null> {
    return this.prisma.guild.findFirst({
      where: { servers: { some: { discordId: serverId } } },
      select: GUILD_SELECT,
    });
  }

  /** Why this can't be sent, in words for the applicant; null when it can. Reads no other site. */
  async check(guild: ApplyGuild, draft: ApplicationDraft): Promise<string | null> {
    if (draft.optionalRole === draft.primaryRole) {
      return 'Your optional role is the same as your primary role. Pick another one, or leave it out.';
    }
    if (requiresLastName(guild.gameVersion) && draft.name.lastName === '') {
      return `Characters in ${guild.gameVersion} have a first and a last name. Type both, like \`Arthas Menethil\`.`;
    }
    if (!armoryNamespaceFor(guild.gameVersion, guild.region)) {
      return `There is no armory for ${guild.gameVersion} yet, so applications can't be sent.`;
    }
    const settings = await this.settings.get(guild.id);
    if (!this.channelFor(settings, draft)) {
      return draft.isPrivate
        ? `${guild.name} takes no private applications yet: an Officer has to choose their channel on Guild Assistant.`
        : `${guild.name} takes no public applications yet: an Officer has to choose their channel on Guild Assistant.`;
    }
    const open = await this.prisma.guildApplication.count({
      where: {
        guildId: guild.id,
        status: 'PENDING',
        OR: [
          { characterName: formatCharacterName(draft.name) },
          { character: { firstName: draft.name.firstName, lastName: draft.name.lastName } },
        ],
      },
    });
    return open > 0
      ? `**${formatCharacterName(draft.name)}** already has an open application to ${guild.name}. The officers will answer that one.`
      : null;
  }

  async send(draft: ApplicationDraft): Promise<SendResult> {
    const guild = await this.prisma.guild.findUnique({
      where: { id: draft.guildId },
      select: GUILD_SELECT,
    });
    if (!guild) return refused('This server is not linked to a guild any more.');
    // Again: things may have changed since it was typed.
    const problem = await this.check(guild, draft);
    if (problem) return refused(problem);
    const settings = await this.settings.get(guild.id);
    const channel = this.channelFor(settings, draft);
    if (!channel) return refused('The guild takes no applications right now.');

    const written = formatCharacterName(draft.name);
    let found: ArmoryCharacterDto;
    try {
      const { firstName, lastName } = draft.name;
      found = await this.lookup.forVersion(guild.gameVersion, guild.region, firstName, lastName);
    } catch (error) {
      if (error instanceof HttpException) return refused(error.message, true);
      throw error;
    }
    // The armory gives the server as its rule set ("Roleplay"), as when signing up with a new one.
    const ruleset = armoryRulesetOf(guild.gameVersion, guild.region, guild.realm);
    if (ruleset && found.realm && found.realm.toLowerCase() !== ruleset.toLowerCase()) {
      return refused(
        `The armory has **${written}** on ${found.realm}, not on ${guild.realm}. Check the name.`,
      );
    }
    const plays = rolesOfClass(guild.gameVersion, found.class);
    for (const role of [draft.primaryRole, draft.optionalRole]) {
      if (role && !plays.includes(ROLE_LABELS[role])) {
        return refused(
          `**${written}** is a ${found.class}, which can't be a ${ROLE_LABELS[role]}. It can be: ${plays.join(', ')}.`,
        );
      }
    }

    // All of it is one change to the character, in the Officers' log and when it fails.
    const by = applicantName(draft.applicant);
    return tracked(this.log, guild.id, draft.name, by, () =>
      this.apply(guild, draft, { settings, channel, found }),
    );
  }

  private async apply(
    guild: ApplyGuild,
    draft: ApplicationDraft,
    {
      settings,
      channel,
      found,
    }: {
      settings: ApplicationSettingsDto;
      channel: ChannelTarget;
      found: ArmoryCharacterDto;
    },
  ): Promise<SendResult> {
    const { name, applicant, primaryRole, optionalRole, referral, introduction, isPrivate } = draft;
    const written = formatCharacterName(name);
    const added = await this.characters.addToGuild(
      guild.id,
      applicant.discordUserId,
      {
        ...name,
        class: found.class,
        race: found.race,
        roles: [primaryRole, ...(optionalRole ? [optionalRole] : [])],
        level: found.level,
      },
      { username: applicant.username, displayName: applicant.displayName ?? null },
    );
    // Named one by one, so a new outcome of `addToGuild` is a refusal here until it is.
    if (!['created', 'claimed', 'joined', 'already-member'].includes(added)) {
      return refused(refusal(added, written, guild));
    }
    const character = await this.prisma.character.findFirst({
      where: {
        gameVersion: guild.gameVersion,
        region: guild.region,
        realm: guild.realm,
        ...name,
      },
      select: { id: true },
    });
    if (!character) throw new Error(`${written} was ${added} but is not there`);
    // Only for one new to the roster (of the roles it plays): the guild has said what others play.
    if (added === 'created' || added === 'joined') {
      await this.characters.setMainSpec(guild.id, character.id, primaryRole);
    }

    const { items, renderUrl } = await this.wearing(character.id);
    const { main } = found.specs;
    const embed = applicationEmbed({
      name: written,
      url: `${this.origin}${characterPagePath({ ...guild, ...name })}`,
      level: found.level,
      race: found.race,
      class: found.class,
      primaryRole,
      optionalRole,
      spec: main?.talentTree ? { talentTree: main.talentTree, points: main.points } : null,
      equipment: items,
      renderUrl,
      introduction,
      applicantDiscordId: applicant.discordUserId,
      referral,
    });
    const problem = channelProblem(guild.id, isPrivate);
    let posted: Posted;
    try {
      posted = await this.post(
        channel.channelId,
        isPrivate,
        embed,
        threadName(written, primaryRole, optionalRole),
      );
    } catch (error) {
      // Without its post there is no application: the roster is as it was before.
      if (added === 'created' || added === 'joined') {
        await this.characters.removeFromGuild(guild.id, character.id);
      }
      this.logger.warn(`Could not post an application: ${String(error)}`);
      await this.problems?.report({ ...problem, channelId: channel.channelId }, error);
      return refused(
        `Your application could not be posted: ${describeDiscordError(error)} Let an Officer know, then try again.`,
        true,
      );
    }
    await this.problems?.clear(problem);

    await this.prisma.guildApplication.create({
      data: {
        guildId: guild.id,
        characterId: character.id,
        characterName: written,
        characterClass: found.class,
        characterLevel: found.level,
        applicantDiscordId: applicant.discordUserId,
        applicantName: applicantName(applicant),
        primaryRole,
        optionalRole,
        referral,
        isPrivate,
        introduction,
        // Left empty (null) when there is nothing.
        ...(items.length > 0 ? { equipment: items } : {}),
        renderUrl,
        serverId: channel.serverId,
        channelId: channel.channelId,
        ...posted,
      },
    });
    await this.attributes.change(guild.id, character.id, {
      add: settings.applicantAttributeId,
      remove: [settings.rejectedAttributeId],
    });
    await this.log?.record(
      guild.id,
      character.id,
      { kind: 'APPLICATION', text: `Applied to the guild as ${ROLE_LABELS[primaryRole]}` },
      applicantName(applicant),
    );
    this.realtime.publish(guild.id, 'applications');
    return {
      sent: true,
      summary: isPrivate
        ? `Your application to **${guild.name}** with **${written}** is with the officers.`
        : `Your application to **${guild.name}** with **${written}** is posted: https://discord.com/channels/${channel.serverId}/${posted.threadId}`,
    };
  }

  /** A forum post for a public one; for a private one a message with a thread on it. */
  private async post(
    channelId: string,
    isPrivate: boolean,
    embed: APIEmbed,
    name: string,
  ): Promise<Posted> {
    if (!isPrivate) {
      const threadId = await this.bot.createForumPost(channelId, name, embed);
      return { messageId: threadId, threadId };
    }
    const messageId = await this.bot.postEmbed(channelId, embed);
    try {
      return { messageId, threadId: await this.bot.startThread(channelId, messageId, name) };
    } catch (error) {
      await this.bot.deleteMessage(channelId, messageId).catch(() => undefined);
      throw error;
    }
  }

  /** What it is wearing and its picture; nothing when the armory has none, which refuses nobody. */
  private async wearing(
    characterId: string,
  ): Promise<{ items: ApplicationItem[]; renderUrl: string | null }> {
    try {
      const answer = await this.equipment.fresh(characterId);
      if (answer.status === 'ok') {
        // The newest gear comes first: what it was just logged out in.
        const items = applicationItems(answer.specs[0]?.items ?? []);
        return { items, renderUrl: answer.media.render };
      }
    } catch (error) {
      this.logger.warn(`No equipment for an application: ${String(error)}`);
    }
    return { items: [], renderUrl: null };
  }

  private channelFor(
    settings: ApplicationSettingsDto,
    { isPrivate }: ApplicationDraft,
  ): ChannelTarget | null {
    return isPrivate ? settings.privateChannel : settings.publicChannel;
  }
}

const applicantName = (applicant: Applicant): string =>
  applicant.displayName ?? applicant.username ?? applicant.discordUserId;

/** Why the character can't be the applicant's, or the guild's. */
function refusal(result: string, written: string, guild: ApplyGuild): string {
  switch (result) {
    case 'duplicate':
      return `**${written}** is someone else's character on Guild Assistant. Ask an Officer to move it to you, then apply again.`;
    case 'wrong-faction':
      return `**${written}** is of the other faction than ${guild.name}.`;
    default:
      return `The armory's **${written}** doesn't fit ${guild.gameVersion} as ${guild.name} plays it.`;
  }
}
