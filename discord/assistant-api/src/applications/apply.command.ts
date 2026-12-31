import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Role } from '@prisma/client';
import type { CommandReply } from '../bot/command-registry.service';
import { Command } from '../bot/decorators/command.decorator';
import { Button, Modal } from '../bot/decorators/interaction-handler.decorator';
import {
  getBooleanOption,
  getInvokerId,
  getModalValue,
  getStringOption,
  type ComponentReply,
  type DiscordInteraction,
  type ModalData,
  type ReplyMessage,
} from '../bot/discord-interaction.types';
import { CacheService } from '../cache/cache.service';
import { formatCharacterName, parseCharacterName } from '../characters/character-name';
import { ROLE_LABELS } from '../characters/role-labels';
import { ApplyService, type Applicant, type ApplicationDraft } from './apply.service';

const INTRODUCTION = 'apply-introduction';
const SEND = 'apply-send';
/** It goes in the application's post, above everything else. */
export const MAX_INTRODUCTION = 2000;
/** How long the application waits for its Send button: time to go and log out in the right gear. */
const DRAFT_MS = 60 * 60_000;
const draftKey = (id: string) => `apply:${id}`;
const EXPIRED = 'This application has expired. Use `/apply` again.';

const sendButton = (id: string) => [
  {
    type: 1,
    components: [{ type: 2, style: 1, label: 'Send application', custom_id: `${SEND}:${id}` }],
  },
];

/** The form the command opens: a few words of their own, or nothing. */
const introductionForm = (id: string, guildName: string): ModalData => ({
  custom_id: `${INTRODUCTION}:${id}`,
  title: `Apply to ${guildName}`.slice(0, 45),
  components: [
    {
      type: 1,
      components: [
        {
          type: 4,
          custom_id: 'introduction',
          label: 'Introduce yourself (optional)',
          style: 2,
          required: false,
          max_length: MAX_INTRODUCTION,
          placeholder: 'A few words about you, or anything the guild should know',
        },
      ],
    },
  ],
});

const isRole = (value: string | undefined): value is Role =>
  value !== undefined && value in ROLE_LABELS;

/**
 * `/apply`: a form to introduce themselves in, then a reminder with a button that sends it. The
 * application is read from the gear and talents the character was last logged out in, hence the
 * reminder: by the time a message after the fact could say so, the gear would have been read already.
 */
@Injectable()
export class ApplyCommand {
  /** The drafts being sent right now, so a second press of the button doesn't send them twice. */
  private readonly sending = new Set<string>();

  constructor(
    private readonly applying: ApplyService,
    private readonly cache: CacheService,
  ) {}

  @Command('apply', { ephemeral: true })
  async apply(interaction: DiscordInteraction): Promise<CommandReply> {
    const applicant = applicantOf(interaction);
    if (!interaction.guild_id || !applicant) {
      return 'Use this command in the guild’s Discord server.';
    }
    const guild = await this.applying.guildOfServer(interaction.guild_id);
    if (!guild) return 'This server is not linked to a guild yet.';

    // "Arthas Menethil", or with the dash the other commands use.
    const typed = getStringOption(interaction, 'character-name') ?? '';
    const name = parseCharacterName(typed.trim().replace(/[\s-]+/g, '-'));
    if (!name) {
      return 'That is not a character name. Type its first and last name, like `Arthas Menethil`: letters only, 2 to 12 in each.';
    }
    const primaryRole = getStringOption(interaction, 'primary-role');
    const optionalRole = getStringOption(interaction, 'optional-role');
    if (!isRole(primaryRole) || (optionalRole !== undefined && !isRole(optionalRole))) {
      return 'Pick your roles from the list.';
    }
    const draft: ApplicationDraft = {
      guildId: guild.id,
      applicant,
      name,
      primaryRole,
      optionalRole: optionalRole ?? null,
      referral: getStringOption(interaction, 'referral')?.trim() || null,
      introduction: null,
      isPrivate: getBooleanOption(interaction, 'private'),
    };
    const problem = await this.applying.check(guild, draft);
    if (problem) return problem;

    const id = randomUUID();
    await this.cache.set(draftKey(id), draft, DRAFT_MS);
    return { modal: introductionForm(id, guild.name) };
  }

  /** What they wrote about themselves, if anything: now the reminder, and the button that sends. */
  @Modal(INTRODUCTION)
  async introduce(interaction: DiscordInteraction): Promise<ComponentReply> {
    const id = interaction.data?.custom_id?.slice(INTRODUCTION.length + 1) ?? '';
    const draft = await this.cache.get<ApplicationDraft>(draftKey(id));
    const guild = await this.applying.guildOfServer(interaction.guild_id ?? '');
    if (!draft || !guild) return EXPIRED;
    const introduction = getModalValue(interaction, 'introduction')?.trim() || null;
    await this.cache.set(draftKey(id), { ...draft, introduction }, DRAFT_MS);
    const { name, primaryRole, optionalRole, isPrivate } = draft;
    return {
      message: {
        content: [
          `**Before you send it:** make sure **${formatCharacterName(name)}** is logged out in the gear and spec you want to raid in. That is what the application will show.`,
          `You are applying to **${guild.name}** as ${[primaryRole, optionalRole]
            .filter((role) => role !== null)
            .map((role) => ROLE_LABELS[role])
            .join(', also ')}. ${
            isPrivate
              ? 'Only the officers will see the application.'
              : 'Everyone in the guild will see the application.'
          }`,
        ].join('\n\n'),
        components: sendButton(id),
      },
    };
  }

  /** On the applicant's own private message, which each answer replaces. */
  @Button(SEND)
  send(interaction: DiscordInteraction): ComponentReply {
    const id = interaction.data?.custom_id?.slice(SEND.length + 1) ?? '';
    return { defer: 'update', work: () => this.sendDraft(id) };
  }

  private async sendDraft(id: string): Promise<ReplyMessage> {
    if (this.sending.has(id)) return { content: 'Your application is being sent.', components: [] };
    this.sending.add(id);
    try {
      const draft = await this.cache.get<ApplicationDraft>(draftKey(id));
      if (!draft) return { content: EXPIRED, components: [] };
      const result = await this.applying.send(draft);
      if (!result.sent && result.retry) {
        return { content: result.problem, components: sendButton(id) };
      }
      await this.cache.delete(draftKey(id));
      return { content: result.sent ? result.summary : result.problem, components: [] };
    } finally {
      this.sending.delete(id);
    }
  }
}

function applicantOf(interaction: DiscordInteraction): Applicant | null {
  const discordUserId = getInvokerId(interaction);
  if (!discordUserId) return null;
  const user = interaction.member?.user ?? interaction.user;
  return {
    discordUserId,
    username: user?.username,
    displayName: interaction.member?.nick ?? user?.global_name,
  };
}
