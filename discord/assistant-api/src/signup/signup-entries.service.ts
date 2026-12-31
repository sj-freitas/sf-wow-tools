import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma, type Role, type SignupStatus } from '@prisma/client';
import { CharacterLogService } from '../characters/character-log.service';
import { formatCharacterName } from '../characters/character-name';
import { playableMainSpec, rolesInGuild } from '../characters/role-labels';
import { PrismaService } from '../database/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import {
  characterRolesInGuild,
  SignupEventsService,
  type EventRow,
  type SignupGuild,
} from './signup-events.service';
import { EVENT_KINDS, layoutOf } from './event-kinds';
import { isEmpty, readBlessings } from './signup-blessings';
import { reasonFor, type Criteria } from './signup-criteria';
import { MAX_NOTE_LENGTH, isClosed, validatePlacements, type Placement } from './signup-rules';
import { SignupSignOffService } from './signup-sign-off.service';
import { hasSeveralRaids, raidNumberOf, raidsOf } from './raids';
import { teamCount } from './teams';

/** One of a person's characters that could go to an event of the guild. */
export interface CharacterOption {
  id: string;
  name: string;
  class: string;
  /** The roles it plays in this guild, or its own when the guild has set none; empty: unknown. */
  roles: Role[];
  /**
   * The spec it mainly plays in this guild (one of `roles`), null when nobody has said and it
   * plays more than one role. The sign-up menu offers it first, and signs a lone character up as
   * it without asking.
   */
  mainSpec: Role | null;
  level: number;
  /** Already on the guild's roster; picking one that isn't adds it. */
  inGuild: boolean;
  /**
   * Why it doesn't meet the event's sign-up criteria (signup-criteria.ts), or null when it does.
   * Always null when the options were asked for without criteria.
   */
  criteriaReason: string | null;
}

export interface SignupChoice {
  characterId: string;
  role: Role;
  status: SignupStatus;
  note?: string;
}

export interface Person {
  discordUserId: string;
  name: string;
  /** An Officer gets raid assist when first signing up (organisers can change it after). */
  isOfficer?: boolean;
}

/** The raid roles of the setup, and its Pally Power config. Left out = unchanged. */
export interface RaidRoles {
  /** Team 1's leader (the event's), by Discord account; null = back to the event's creator. */
  leaderDiscordUserId?: string | null;
  /** Team 1's master looter, by Discord account; null = no master looter. */
  masterLooterDiscordUserId?: string | null;
  /**
   * The later teams' leader and master looter, in a split event (`teams.ts`); null = nobody.
   * Teams left out are unchanged.
   */
  teams?: readonly {
    team: number;
    leaderDiscordUserId: string | null;
    masterLooterDiscordUserId: string | null;
  }[];
  /** Exactly the sign-ups that have assist. */
  assistEntryIds?: readonly string[];
  /** The whole Pally Power config (signup-blessings.ts); null or {} = none. */
  blessings?: unknown;
}

export const CLOSED_MESSAGE = 'Sign-ups for this event are closed.';

/**
 * People's answers to events, from Discord and from the backoffice. `override` is for the event's
 * owner and Officers managing someone else's sign-up: it also works once the event is closed.
 */
@Injectable()
export class SignupEntriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SignupEventsService,
    private readonly realtime: RealtimeService,
    /** Redoes Autosort's assignments when someone with a job signs off (left out in tests). */
    @Optional() private readonly signOffs?: SignupSignOffService,
    @Optional() private readonly log?: CharacterLogService,
  ) {}

  /**
   * The person's characters that fit the guild: same game version, region, server and faction.
   * Mains first. Characters on that server but in no guild (or another one) are offered too.
   * With `criteria`, each one carries why it doesn't meet the event's sign-up criteria (none of
   * them are left out: Discord's menu filters, and Officers may sign up one that doesn't).
   */
  async characterOptions(
    guild: SignupGuild,
    discordUserId: string,
    criteria: Criteria | null = null,
  ): Promise<CharacterOption[]> {
    const characters = await this.prisma.character.findMany({
      where: {
        player: { discordUserId },
        gameVersion: guild.gameVersion,
        region: guild.region,
        realm: guild.realm,
        faction: guild.faction,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        class: true,
        roles: true,
        level: true,
        attributes: { select: { attributeId: true } },
        guilds: { where: { guildId: guild.id }, select: { id: true, roles: true, mainSpec: true } },
      },
    });
    return characters
      .map((character) => {
        // The roles and main spec are this guild's: a character on the server but in another guild
        // has no membership here, so it falls back to its own roles and has no main spec.
        const roles = rolesInGuild(character.roles, character.guilds[0]?.roles);
        return {
          id: character.id,
          name: formatCharacterName(character),
          class: character.class,
          roles,
          mainSpec: playableMainSpec(roles, character.guilds[0]?.mainSpec ?? null),
          level: character.level,
          inGuild: character.guilds.length > 0,
          criteriaReason: criteria
            ? reasonFor(criteria, {
                level: character.level,
                attributeIds: character.attributes.map((held) => held.attributeId),
              })
            : null,
        };
      })
      .sort((a, b) => Number(b.inGuild) - Number(a.inGuild) || a.name.localeCompare(b.name));
  }

  /** Signs the person up with a character and role, in a status; replaces their earlier answer. */
  async signUp(
    event: EventRow,
    guild: SignupGuild,
    person: Person,
    choice: SignupChoice,
    override = false,
  ): Promise<{ characterName: string }> {
    if (!override && isClosed(event)) throw new BadRequestException(CLOSED_MESSAGE);
    if (!EVENT_KINDS[event.kind].usesCharacters) {
      throw new BadRequestException('People sign up to this event as themselves, not a character.');
    }
    // Discord and a member's own sign-up must meet the event's criteria; an Officer acting for
    // someone (`override`) may sign up a character that doesn't, shown with a warning.
    const criteria = override ? null : await this.events.criteriaFor(event);
    const options = await this.characterOptions(guild, person.discordUserId, criteria);
    const character = options.find((option) => option.id === choice.characterId);
    if (!character) {
      throw new BadRequestException(
        `That character is not one of ${override ? 'theirs' : 'yours'} on ${guild.realm}.`,
      );
    }
    if (character.roles.length > 0 && !character.roles.includes(choice.role)) {
      throw new BadRequestException(`${character.name} does not play that role.`);
    }
    if (character.criteriaReason !== null) {
      throw new BadRequestException(
        `${character.name} cannot sign up to this event: ${character.criteriaReason}.`,
      );
    }
    const note = this.note(choice.status, choice.note);
    const before = event.entries.find((entry) => entry.discordUserId === person.discordUserId);

    const data = {
      discordName: person.name,
      characterId: character.id,
      role: choice.role,
      status: choice.status,
      note,
      ...(choice.status === 'ABSENT' ? { groupNumber: null, groupSlot: null, team: 1 } : {}),
    };
    await this.prisma.signupEntry.upsert({
      where: { eventId_discordUserId: { eventId: event.id, discordUserId: person.discordUserId } },
      create: {
        eventId: event.id,
        discordUserId: person.discordUserId,
        assist: person.isOfficer ?? false,
        ...data,
      },
      update: data,
    });
    if (!character.inGuild) {
      // Signing up to the guild's event with a character puts it on the guild's roster.
      await this.prisma.characterGuildMembership.createMany({
        data: [{ characterId: character.id, guildId: guild.id }],
        skipDuplicates: true,
      });
      // An Officer signing someone up (`override`) isn't named here: only that it happened.
      await this.log?.record(
        guild.id,
        character.id,
        { kind: 'ROSTER', text: `Added to the roster: signed up to ${event.title}` },
        override ? null : person.name,
      );
      this.realtime.publish(guild.id, 'characters');
    }
    if (choice.status === 'ABSENT' && before) await this.leaveRaids(before.id);
    this.changed(event);
    if (choice.status === 'ABSENT' && before) this.signedOff(event, before);
    return { characterName: character.name };
  }

  /**
   * Changes only the status (and note) of the person's sign-up, keeping its character. Absent
   * works without one, and so does everything on a members event; on a characters event, Signed
   * up, Late and Tentative need a sign-up with a character first
   * ('needs-character' returned).
   */
  async setStatus(
    event: EventRow,
    person: Person,
    status: SignupStatus,
    note?: string,
    override = false,
  ): Promise<'updated' | 'needs-character'> {
    if (!override && isClosed(event)) throw new BadRequestException(CLOSED_MESSAGE);
    const existing = event.entries.find((entry) => entry.discordUserId === person.discordUserId);
    // A characters event needs one to come (Absent doesn't); a members event never does.
    if (EVENT_KINDS[event.kind].usesCharacters && status !== 'ABSENT' && !existing?.characterId) {
      return 'needs-character';
    }
    const data = {
      discordName: person.name,
      status,
      note: this.note(status, note),
      ...(status === 'ABSENT' ? { groupNumber: null, groupSlot: null, team: 1 } : {}),
    };
    await this.prisma.signupEntry.upsert({
      where: { eventId_discordUserId: { eventId: event.id, discordUserId: person.discordUserId } },
      create: {
        eventId: event.id,
        discordUserId: person.discordUserId,
        assist: person.isOfficer ?? false,
        ...data,
      },
      update: data,
    });
    if (status === 'ABSENT' && existing) await this.leaveRaids(existing.id);
    this.changed(event);
    if (status === 'ABSENT' && existing) this.signedOff(event, existing);
    return 'updated';
  }

  /** Absent: out of the groups of the raids after the first, as of the first's (on the sign-up). */
  private async leaveRaids(entryId: string): Promise<void> {
    await this.prisma.signupRaidPlace.deleteMany({ where: { entryId } });
  }

  /**
   * Someone who was in the raid signed off: Autosort's assignments are redone without them, in
   * each of the event's raids they were in. `event` is as it was before.
   */
  private signedOff(event: EventRow, { id }: { id: string }): void {
    for (const raid of raidsOf(event)) {
      const before = raid.entries.find((entry) => entry.id === id);
      if (!before) continue;
      this.signOffs?.signedOff(raid, {
        id: before.id,
        groupNumber: before.groupNumber,
        groupSlot: before.groupSlot,
        team: before.team,
        role: before.role,
        status: before.status,
        characterClass: before.character?.class ?? null,
      });
    }
  }

  /**
   * Changes only the role of someone's sign-up (organisers, from the raid setup), keeping its
   * character, status and place: to a role its character plays in this guild, or any when those
   * aren't known (as signing up allows).
   */
  async setRole(event: EventRow, entryId: string, role: Role): Promise<void> {
    const entry = event.entries.find((candidate) => candidate.id === entryId);
    if (!entry) throw new NotFoundException('That sign-up no longer exists.');
    if (!entry.character) {
      throw new BadRequestException(`${entry.discordName} signed up without a character.`);
    }
    const roles = characterRolesInGuild(entry.character, event.guildId);
    if (roles.length > 0 && !roles.includes(role)) {
      throw new BadRequestException(
        `${formatCharacterName(entry.character)} does not play that role.`,
      );
    }
    if (entry.role === role) return;
    await this.prisma.signupEntry.update({ where: { id: entry.id }, data: { role } });
    this.changed(event);
  }

  async remove(event: EventRow, entryId: string): Promise<void> {
    const { count } = await this.prisma.signupEntry.deleteMany({
      where: { id: entryId, eventId: event.id },
    });
    if (count === 0) throw new NotFoundException('That sign-up no longer exists.');
    this.changed(event);
  }

  /**
   * Saves the setup: who is in which team's group and place (everyone else on the bench, which
   * the teams share), and, when given, the raid roles. A leader or master looter that is picked must
   * be signed up (and not absent); whoever leads the event already stays when they aren't (its
   * creator, until someone else is picked). On an event with several raids, all of it is the one's
   * the event is seen as (`eventOfRaid`), but assist: that is the sign-up's, the same in every raid.
   */
  async savePlacements(
    event: EventRow,
    placements: readonly Placement[],
    roles: RaidRoles = {},
  ): Promise<void> {
    const teams = teamCount(event);
    const problem = validatePlacements(placements, event.entries, layoutOf(event), teams);
    if (problem) throw new BadRequestException(problem);
    const coming = new Set(
      event.entries.filter((entry) => entry.status !== 'ABSENT').map((e) => e.discordUserId),
    );
    const laterTeams = (roles.teams ?? []).filter((team) => team.team !== 1);
    if (laterTeams.some((team) => team.team < 1 || team.team > teams)) {
      throw new BadRequestException('That team no longer exists. Reload the page.');
    }
    const leading = event.leaderDiscordUserId ?? event.createdByDiscordId;
    for (const [id, what] of [
      [roles.leaderDiscordUserId === leading ? null : roles.leaderDiscordUserId, 'The leader'],
      [roles.masterLooterDiscordUserId, 'The master looter'],
      ...laterTeams.flatMap(
        (team) =>
          [
            [team.leaderDiscordUserId, `Team ${team.team}’s leader`],
            [team.masterLooterDiscordUserId, `Team ${team.team}’s master looter`],
          ] as const,
      ),
    ] as const) {
      if (id && !coming.has(id)) throw new BadRequestException(`${what} isn’t signed up.`);
    }
    const ids = new Set(event.entries.map((entry) => entry.id));
    if (roles.assistEntryIds?.some((id) => !ids.has(id))) {
      throw new BadRequestException('Someone with assist is no longer signed up. Reload the page.');
    }
    // The Pally Power config: nothing set is stored as null, so an event without one holds no JSON.
    let blessings: Prisma.InputJsonValue | typeof Prisma.DbNull | undefined;
    if (roles.blessings !== undefined) {
      if (roles.blessings === null) {
        blessings = Prisma.DbNull;
      } else {
        const read = readBlessings(roles.blessings, ids);
        if ('problem' in read) throw new BadRequestException(read.problem);
        blessings = isEmpty(read.blessings)
          ? Prisma.DbNull
          : (read.blessings as unknown as Prisma.InputJsonValue);
      }
    }
    // The leader (the creator when none is set) never also has assist, unless there are other raids
    // for them to have it in (the setups leave it out where they lead).
    const leader =
      roles.leaderDiscordUserId === undefined
        ? leading
        : (roles.leaderDiscordUserId ?? event.createdByDiscordId);
    const assistEntryIds = hasSeveralRaids(event)
      ? roles.assistEntryIds
      : roles.assistEntryIds?.filter(
          (id) => event.entries.find((entry) => entry.id === id)?.discordUserId !== leader,
        );
    // The raid it is, when that is one after the first: its own row holds what the event's fields
    // and the sign-ups hold for the first.
    const later = event.raids?.find((raid) => raid.number === event.raid);
    const own = {
      ...(roles.leaderDiscordUserId !== undefined
        ? { leaderDiscordUserId: roles.leaderDiscordUserId }
        : {}),
      ...(roles.masterLooterDiscordUserId !== undefined
        ? { masterLooterDiscordUserId: roles.masterLooterDiscordUserId }
        : {}),
      ...(blessings !== undefined ? { blessings } : {}),
    };
    const placed = placements.flatMap(({ entryId, group, slot, team }) =>
      group === null || slot === null
        ? []
        : [{ entryId, groupNumber: group, groupSlot: slot, team: team ?? 1 }],
    );
    await this.prisma.$transaction([
      ...(Object.keys(own).length === 0
        ? []
        : [
            later
              ? this.prisma.signupRaid.update({ where: { id: later.id }, data: own })
              : this.prisma.signupEvent.update({ where: { id: event.id }, data: own }),
          ]),
      ...(assistEntryIds
        ? [
            this.prisma.signupEntry.updateMany({
              where: { eventId: event.id },
              data: { assist: false },
            }),
            this.prisma.signupEntry.updateMany({
              where: { eventId: event.id, id: { in: [...assistEntryIds] } },
              data: { assist: true },
            }),
          ]
        : []),
      ...laterTeams.map((team) =>
        this.prisma.signupTeam.update({
          where: {
            eventId_raid_number: {
              eventId: event.id,
              raid: raidNumberOf(event),
              number: team.team,
            },
          },
          data: {
            leaderDiscordUserId: team.leaderDiscordUserId,
            masterLooterDiscordUserId: team.masterLooterDiscordUserId,
          },
        }),
      ),
      ...(later
        ? [
            this.prisma.signupRaidPlace.deleteMany({ where: { raidId: later.id } }),
            this.prisma.signupRaidPlace.createMany({
              data: placed.map((place) => ({ raidId: later.id, ...place })),
            }),
          ]
        : [
            this.prisma.signupEntry.updateMany({
              where: { eventId: event.id },
              data: { groupNumber: null, groupSlot: null, team: 1 },
            }),
            ...placed.map(({ entryId, ...place }) =>
              this.prisma.signupEntry.update({ where: { id: entryId }, data: place }),
            ),
          ]),
    ]);
    this.changed(event);
  }

  private note(status: SignupStatus, note: string | undefined): string {
    if (status !== 'LATE' && status !== 'TENTATIVE') return '';
    const text = (note ?? '').trim();
    if (text.length > MAX_NOTE_LENGTH) {
      throw new BadRequestException(`The note can be at most ${MAX_NOTE_LENGTH} characters.`);
    }
    return text;
  }

  private changed(event: { id: string; guildId: string }): void {
    this.events.refresh(event.id);
    this.realtime.publish(event.guildId, 'signup');
  }
}
