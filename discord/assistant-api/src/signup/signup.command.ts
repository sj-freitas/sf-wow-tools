import { HttpException, Injectable } from '@nestjs/common';
import type { Role, SignupStatus } from '@prisma/client';
import { Command } from '../bot/decorators/command.decorator';
import { Button, Modal, Select } from '../bot/decorators/interaction-handler.decorator';
import {
  getInvokerId,
  getModalValue,
  getStringOption,
  type ComponentReply,
  type DiscordInteraction,
  type ReplyMessage,
} from '../bot/discord-interaction.types';
import { timezoneOfRegion } from '../config/regions';
import { guildPath } from '../guilds/guild-path';
import { ClassEmojiService } from '../discord/class-emojis.service';
import { EVENT_KINDS, isEventKind } from './event-kinds';
import { SignupAccessService } from './signup-access.service';
import { SignupEntriesService, type CharacterOption, type Person } from './signup-entries.service';
import { SignupJoinService, type AddedCharacter } from './signup-join.service';
import { SignupEventsService, type EventRow, type SignupGuild } from './signup-events.service';
import {
  PREFIX,
  compactId,
  customId,
  expandId,
  parseCustomId,
  roleCode,
  roleOfCode,
  statusCode,
  type ParsedId,
} from './signup-ids';
import { describeCriteria, isUnrestricted } from './signup-criteria';
import { addCharacterUrl } from './signup-links';
import { messageUrl } from './signup-messages';
import {
  MAX_NOTE_LENGTH,
  ROLE_CATEGORIES,
  ROLE_EMOJI,
  canCreateEvents,
  canPostIn,
  isClosed,
} from './signup-rules';
import { nextHalfHourIn, parseEventStart, resolveTimezone, todayIn } from './signup-time';
import { requiresLastName } from '../game/games';

const ALL_ROLES: Role[] = ROLE_CATEGORIES.map((category) => category.role);
const ROLE_NAMES: Record<Role, string> = Object.fromEntries(
  ROLE_CATEGORIES.map(({ role, label }) => [role, label.split(' ').slice(1).join(' ')]),
) as Record<Role, string>;

const NO_EVENT = 'This event no longer exists.';
const CLOSED = 'Sign-ups for this event are closed.';
/** Discord allows this many options in a select menu. */
const MAX_OPTIONS = 25;

/** Who pressed the button: a `Person` for sign-ups, with their roles for permission checks. */
interface Invoker extends Person {
  id: string;
  roleIds?: string[];
}

/**
 * `/create-event`, and the sign-up post's buttons with the private steps that follow them:
 *
 *   Sign up   -> one menu of your characters in each role they play ("Darkshivan · 🛡️ Tank"),
 *                each one's main spec first -> signed up. One character with a main spec and no
 *                answer yet: signed up as it at once, with the menu to change it (and without the
 *                menu when that character plays a single role: nothing to pick).
 *   Late / Tentative -> (no character signed up yet: the same menu) -> a form for a note -> saved
 *   Absent    -> saved (no character needed)
 *
 * A members event (`type: Members`) has no characters: Sign up signs you up as yourself, and Late
 * and Tentative go straight to the note.
 *
 * Nothing on Guild Assistant yet? **Add a character** asks for the name in a form, the armory fills
 * the rest in and the character joins the guild's roster (`SignupJoinService`), and the same menu
 * follows — so a new player signs up without ever leaving Discord.
 *
 * Discord waits only 3 seconds for an answer, so anything that reads or writes more than a little
 * answers "thinking…" first (`defer`) and fills the answer in when done. Forms (modals) must be
 * opened straight away, so the steps that open one only look at what the button carries, or make
 * one small query.
 */
@Injectable()
export class SignupCommand {
  constructor(
    private readonly events: SignupEventsService,
    private readonly entries: SignupEntriesService,
    private readonly access: SignupAccessService,
    private readonly classEmojis: ClassEmojiService,
    private readonly joining: SignupJoinService,
  ) {}

  // Deferred: it posts in Discord and writes the event, which can take more than 3 seconds.
  @Command('create-event', { ephemeral: true, defer: true })
  async createEvent(interaction: DiscordInteraction): Promise<string> {
    const invoker = invokerOf(interaction);
    const serverId = interaction.guild_id;
    if (!serverId || !invoker) return 'Use this command in your guild’s Discord server.';
    const guild = await this.events.findGuildOfServer(serverId);
    if (!guild) return 'This server is not linked to a guild yet.';

    const viewer = await this.access.forDiscordMember(guild, invoker, serverId);
    if (!canCreateEvents(viewer)) {
      return 'Only Officers and members with the EventCreator role can create events.';
    }
    const settings = await this.events.getSettings(guild.id);
    const pickedChannel = getStringOption(interaction, 'channel');
    const channel = pickedChannel
      ? { serverId, channelId: pickedChannel }
      : settings.channelId && settings.channelServerId
        ? { serverId: settings.channelServerId, channelId: settings.channelId }
        : null;
    if (!channel) {
      return 'There is no event channel yet. Pick a channel, or set one in the backoffice (Events → Settings).';
    }
    if (!canPostIn(viewer, settings.channelId, channel.channelId)) {
      return settings.channelId
        ? `Only Officers can post events outside <#${settings.channelId}>.`
        : 'Only Officers can post events until an event channel is set.';
    }

    const zone = resolveTimezone(
      getStringOption(interaction, 'timezone'),
      timezoneOfRegion(guild.region),
    );
    if (!zone) {
      return 'Unknown timezone. Use ST (server time), UTC, an offset like +02:00, or a name like Europe/Lisbon.';
    }
    // No time: the next full or half hour. No date: today, in the event's timezone (or the day
    // of that next half hour, which late at night is tomorrow).
    const date = getStringOption(interaction, 'date');
    const time = getStringOption(interaction, 'time');
    const soon = nextHalfHourIn(zone);
    const startsAt = parseEventStart(
      date ?? (time ? todayIn(zone) : soon.date),
      time ?? soon.time,
      zone,
    );
    if (typeof startsAt === 'string') return startsAt;

    try {
      const event = await this.events.create(
        guild,
        { discordId: invoker.id, name: invoker.name },
        {
          kind: kindOption(getStringOption(interaction, 'type')),
          title: getStringOption(interaction, 'name') ?? '',
          description: getStringOption(interaction, 'description') ?? '',
          location: getStringOption(interaction, 'location') ?? '',
          startsAt,
          timezone: zone,
        },
        channel,
      );
      const where = event.messageId
        ? messageUrl(event.serverId, event.channelId, event.messageId)
        : `<#${event.channelId}>`;
      return `Event created: ${where}`;
    } catch (error) {
      return explain(error);
    }
  }

  @Button(PREFIX.join)
  join(interaction: DiscordInteraction): ComponentReply {
    return {
      defer: 'reply',
      work: () =>
        this.withEvent(interaction, async (event, guild, invoker) => {
          if (EVENT_KINDS[event.kind].usesCharacters) {
            return this.characterMenu(event, guild, invoker, 'AVAILABLE');
          }
          // A members event: you sign up as yourself, nothing to pick.
          await this.entries.setStatus(event, invoker, 'AVAILABLE');
          return `✅ You are signed up for **${event.title}**.`;
        }),
    };
  }

  @Button(PREFIX.late)
  async late(interaction: DiscordInteraction): Promise<ComponentReply> {
    return this.statusButton(interaction, 'LATE');
  }

  @Button(PREFIX.tentative)
  async tentative(interaction: DiscordInteraction): Promise<ComponentReply> {
    return this.statusButton(interaction, 'TENTATIVE');
  }

  @Button(PREFIX.absent)
  absent(interaction: DiscordInteraction): ComponentReply {
    return {
      defer: 'reply',
      work: () =>
        this.withEvent(interaction, async (event, _guild, invoker) => {
          await this.entries.setStatus(event, invoker, 'ABSENT');
          return `You are marked as absent for **${event.title}**. Changed your mind? Press Sign up.`;
        }),
    };
  }

  /**
   * The menu's pick (`<character>.<role>`): signs up, or (Late / Tentative) opens the note form
   * at once — the form must come straight away, so nothing is looked up here; the sign-up is
   * checked when the form is sent.
   */
  @Select(PREFIX.pick)
  pick(interaction: DiscordInteraction): ComponentReply {
    const parsed = parseCustomId(interaction.data?.custom_id);
    const choice = parseChoice(interaction.data?.values?.[0]);
    if (!parsed || !choice) return { update: { content: NO_EVENT, components: [] } };
    const status = parsed.status ?? 'AVAILABLE';
    if (status === 'LATE' || status === 'TENTATIVE') {
      return noteForm(
        customId(
          PREFIX.note,
          compactId(parsed.eventId),
          statusCode(status),
          compactId(choice.characterId),
          roleCode(choice.role),
        ),
        status,
      );
    }
    return {
      defer: 'update',
      work: () =>
        this.withEvent(interaction, async (event, guild, invoker) => {
          const { characterName } = await this.entries.signUp(event, guild, invoker, {
            ...choice,
            status,
          });
          return { content: done(event, status, characterName, choice.role), components: [] };
        }),
    };
  }

  /**
   * "Add a character": the name form, which Discord needs at once, so only what the button carries
   * and one small query (the guild, for whether its version has last names) go into it.
   */
  @Button(PREFIX.add)
  async addCharacter(interaction: DiscordInteraction): Promise<ComponentReply> {
    const parsed = parseCustomId(interaction.data?.custom_id);
    if (!parsed) return NO_EVENT;
    const guild = await this.events.findGuildOfServer(interaction.guild_id ?? '');
    if (!guild) return 'This server is not linked to a guild yet.';
    return nameForm(
      customId(PREFIX.add, compactId(parsed.eventId), statusCode(parsed.status ?? 'AVAILABLE')),
      guild,
    );
  }

  /**
   * The name they typed: the armory fills the character in and it joins the roster, then they say
   * which roles it plays (when its class can play more than one), and then the same menu as
   * always — which signs them up at once when there is nothing left to pick.
   */
  @Modal(PREFIX.add)
  addCharacterName(interaction: DiscordInteraction): ComponentReply {
    const firstName = getModalValue(interaction, 'first_name') ?? '';
    const lastName = getModalValue(interaction, 'last_name') ?? '';
    return {
      defer: 'reply',
      work: () =>
        this.withEvent(interaction, async (event, guild, invoker, parsed) => {
          const status = parsed.status ?? 'AVAILABLE';
          const result = await this.joining.addFromArmory(
            guild,
            { discordUserId: invoker.discordUserId, ...discordNamesOf(interaction) },
            { firstName, lastName },
          );
          if (!result.added) {
            return {
              content: result.problem,
              components: [{ type: 1, components: this.characterLinks(guild, event, status) }],
            };
          }
          const added = result.character;
          if (added && added.canPlay.length > 1) {
            return rolesForm(event, status, added, result.summary);
          }
          return this.characterMenu(event, guild, invoker, status, result.summary);
        }),
    };
  }

  /**
   * The roles they ticked for the character they just added: saved as this guild's (its own
   * roster's), then the usual menu — which signs them up at once when one role is left to pick.
   */
  @Select(PREFIX.roles)
  pickRoles(interaction: DiscordInteraction): ComponentReply {
    const parsed = parseCustomId(interaction.data?.custom_id);
    const roles = (interaction.data?.values ?? [])
      .map((value) => roleOfCode(value))
      .filter((role): role is Role => role !== null);
    const characterId = parsed?.characterId;
    if (!characterId || roles.length === 0)
      return { update: { content: NO_EVENT, components: [] } };
    return {
      // Their own private menu, which can be replaced.
      defer: 'update',
      work: () =>
        this.withEvent(interaction, async (event, guild, invoker, id) => {
          const status = id.status ?? 'AVAILABLE';
          const problem = await this.joining.setRoles(guild, characterId, roles, invoker.name);
          if (problem) return { content: problem, components: [] };
          const plays = `You play ${andList(roles.map((role) => ROLE_NAMES[role]))}.`;
          return cleared(await this.characterMenu(event, guild, invoker, status, plays));
        }),
    };
  }

  /** The Late / Tentative note. With a character and role it completes a new sign-up. */
  @Modal(PREFIX.note)
  saveNote(interaction: DiscordInteraction): ComponentReply {
    const parsed = parseCustomId(interaction.data?.custom_id);
    const note = getModalValue(interaction, 'note') ?? '';
    const status = parsed?.status ?? 'LATE';
    if (parsed?.characterId && parsed.role) {
      const choice = { characterId: parsed.characterId, role: parsed.role };
      return {
        // Opened from the user's own private menu, which can be replaced.
        defer: 'update',
        work: () =>
          this.withEvent(interaction, async (event, guild, invoker) => {
            const { characterName } = await this.entries.signUp(event, guild, invoker, {
              ...choice,
              status,
              note,
            });
            return { content: done(event, status, characterName, choice.role), components: [] };
          }),
      };
    }
    return {
      defer: 'reply',
      work: () =>
        this.withEvent(interaction, async (event, _guild, invoker) => {
          const result = await this.entries.setStatus(event, invoker, status, note);
          return result === 'updated'
            ? `You are marked as ${status === 'LATE' ? 'late' : 'tentative'} for **${event.title}**.`
            : 'Sign up with a character first.';
        }),
    };
  }

  /**
   * Late / Tentative: someone already signed up with a character gets the note form straight
   * away (one small query decides); anyone else the character menu first.
   */
  private async statusButton(
    interaction: DiscordInteraction,
    status: SignupStatus,
  ): Promise<ComponentReply> {
    const parsed = parseCustomId(interaction.data?.custom_id);
    const invoker = invokerOf(interaction);
    if (!parsed || !invoker) return NO_EVENT;
    const peek = await this.events.peek(parsed.eventId, invoker.id);
    if (!peek) return NO_EVENT;
    if (isClosed(peek)) return CLOSED;
    // Straight to the note when there's no character to pick: already signed up with one, or a
    // members event (people sign up as themselves).
    if (peek.hasCharacter || !EVENT_KINDS[peek.kind].usesCharacters) {
      return noteForm(customId(PREFIX.note, compactId(parsed.eventId), statusCode(status)), status);
    }
    return {
      defer: 'reply',
      work: () =>
        this.withEvent(interaction, (event, guild, who) =>
          this.characterMenu(event, guild, who, status),
        ),
    };
  }

  /**
   * Loads the event the component belongs to (for deferred work) and turns refusals into a
   * private answer.
   */
  private async withEvent(
    interaction: DiscordInteraction,
    handle: (
      event: EventRow,
      guild: SignupGuild,
      invoker: Invoker,
      parsed: ParsedId,
    ) => Promise<string | ReplyMessage>,
  ): Promise<string | ReplyMessage> {
    const parsed = parseCustomId(interaction.data?.custom_id);
    const invoker = invokerOf(interaction);
    if (!parsed || !invoker) return NO_EVENT;
    const event = await this.events.loadById(parsed.eventId);
    if (!event) return NO_EVENT;
    if (isClosed(event)) return CLOSED;
    const guild = await this.events.findGuild(event.guildId);
    try {
      // An Officer signing up gets raid assist (only read when their sign-up is first made).
      const viewer = await this.access.forDiscordMember(guild, invoker, interaction.guild_id ?? '');
      invoker.isOfficer = viewer.isOfficer;
      return await handle(event, guild, invoker, parsed);
    } catch (error) {
      return explain(error);
    }
  }

  /**
   * One menu: each of the person's characters in each role it plays (those in the guild first, and
   * each character's main spec before its other roles), shown with its class colour. Picking one is
   * the whole sign-up. (Or how to add a character.)
   *
   * Someone whose only character has a main spec is signed up as it straight away — pressing the
   * button said everything there was to say — and the menu comes with the confirmation so they can
   * still change it. Someone changing an answer they already gave is never signed up without
   * picking.
   *
   * An event with sign-up criteria (signup-criteria.ts) offers only the characters that meet them,
   * so nothing else can be picked; when none of theirs does, the answer says what the event asks
   * for.
   */
  private async characterMenu(
    event: EventRow,
    guild: SignupGuild,
    invoker: Invoker,
    status: SignupStatus,
    /** A line to open with, when something happened first ("… is on the roster"). */
    intro?: string,
  ): Promise<string | ReplyMessage> {
    const criteria = await this.events.criteriaFor(event);
    const [all, emojiOf] = await Promise.all([
      this.entries.characterOptions(guild, invoker.id, criteria),
      this.classEmojis.forGame(guild.gameVersion),
    ]);
    const options = all.filter((option) => option.criteriaReason === null);
    const links = {
      type: 1,
      components: this.characterLinks(guild, event, status, all.length > 0),
    };
    if (options.length === 0) {
      const none = this.joining.canAdd(guild)
        ? `You have no characters on ${guild.realm} (${faction(guild)}) yet. Press **Add a character** and type its name: the armory fills in the rest.`
        : `You have no characters on ${guild.realm} (${faction(guild)}) yet. Add one on the website, then press the button again.`;
      return {
        content: opening(
          intro,
          all.length > 0 && !isUnrestricted(criteria)
            ? `Who can sign up to **${event.title}**: ${describeCriteria(criteria)}. None of your characters on ${guild.realm} can. Ask an Officer if you think you should be in.`
            : none,
        ),
        components: [links],
      };
    }
    const mine = event.entries.find((entry) => entry.discordUserId === invoker.id);
    const choices = options.flatMap((option) =>
      rolesToOffer(option).map((role) => ({ option, role })),
    );
    // What they are signed up as now, marked in the menu.
    let signedAs: { characterId: string | null; role: Role | null } | null = mine ?? null;
    let signedUp: string | null = null;
    // Their first answer to the event, with one character that has a main spec (one that plays a
    // single role always has one): there is nothing to decide, so pressing the button is the
    // sign-up itself. Plays more roles? The menu still follows, to change it.
    const only = status === 'AVAILABLE' && !mine && options.length === 1 ? options[0] : null;
    if (only?.mainSpec) {
      const { characterName } = await this.entries.signUp(event, guild, invoker, {
        characterId: only.id,
        role: only.mainSpec,
        status,
      });
      signedUp = done(event, status, characterName, only.mainSpec);
      // One character, one role: there was never anything to pick.
      if (choices.length === 1) return opening(intro, signedUp);
      signedAs = { characterId: only.id, role: only.mainSpec };
    }
    const shown = choices.slice(0, MAX_OPTIONS);
    // Nothing is preselected: Discord only reports a pick that changes the selection, so a
    // preselected option could never be chosen. The current one says so instead.
    return {
      content: opening(
        intro,
        (signedUp === null
          ? `**${event.title}** · sign up${statusSuffix(status)} as:`
          : `${signedUp}\n-# Pick another character or role to change it.`) +
          (choices.length > shown.length
            ? `\n-# Showing ${shown.length} of ${choices.length}: those in the guild first.`
            : ''),
      ),
      components: [
        {
          type: 1,
          components: [
            {
              type: 3,
              custom_id: customId(PREFIX.pick, compactId(event.id), statusCode(status)),
              placeholder: 'Pick a character and role',
              options: shown.map(({ option, role }) => {
                const emoji = emojiOf(option.class);
                const current = signedAs?.characterId === option.id && signedAs.role === role;
                return {
                  label: `${option.name} · ${ROLE_EMOJI[role]} ${ROLE_NAMES[role]}`,
                  value: `${compactId(option.id)}.${roleCode(role)}`,
                  description: describeCharacter(option, current, role === option.mainSpec),
                  ...(emoji ? { emoji: { id: emoji.id, name: emoji.name } } : {}),
                };
              }),
            },
          ],
        },
        links,
      ],
    };
  }

  /**
   * Add a character here, where the armory can be asked; the website is offered only where it
   * cannot, so signing up for the first time never means leaving Discord. Someone who has no
   * character yet gets that one button and nothing else to read.
   */
  private characterLinks(
    guild: SignupGuild,
    event: EventRow,
    status: SignupStatus,
    hasCharacters = true,
  ) {
    const here = this.joining.canAdd(guild);
    return [
      ...(here
        ? [
            {
              type: 2,
              style: 1,
              label: 'Add a character',
              custom_id: customId(PREFIX.add, compactId(event.id), statusCode(status)),
            },
          ]
        : [
            {
              type: 2,
              style: 5,
              label: 'Add on the website',
              url: addCharacterUrl(this.events.origin, guild),
            },
          ]),
      ...(hasCharacters
        ? [
            {
              type: 2,
              style: 5,
              label: 'Edit characters',
              url: `${this.events.origin}/${guildPath(guild)}/roster`,
            },
          ]
        : []),
    ];
  }
}

/** A menu value `<character>.<role>` (compact id, role letter). */
function parseChoice(value: string | undefined): { characterId: string; role: Role } | null {
  const [character, code] = (value ?? '').split('.');
  const characterId = expandId(character);
  const role = roleOfCode(code);
  return characterId && role ? { characterId, role } : null;
}

/** What to say first, when something happened before the answer. */
const opening = (intro: string | undefined, text: string): string =>
  intro === undefined ? text : `${intro}\n${text}`;

/**
 * "Which roles do you play?": the roles its class can play, with the ones its talents say ticked.
 * Only asked when there is a choice; the sign-up menu follows whatever they tick.
 */
function rolesForm(
  event: EventRow,
  status: SignupStatus,
  character: AddedCharacter,
  intro: string,
): ReplyMessage {
  const plays = new Set(character.roles);
  return {
    content: `${intro}\nWhich roles do you play? Tick every one you want to be asked for.`,
    components: [
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: customId(
              PREFIX.roles,
              compactId(event.id),
              statusCode(status),
              compactId(character.id),
            ),
            placeholder: 'Pick the roles you play',
            min_values: 1,
            max_values: character.canPlay.length,
            options: character.canPlay.map((role) => ({
              label: `${ROLE_EMOJI[role]} ${ROLE_NAMES[role]}`,
              value: roleCode(role),
              default: plays.has(role),
            })),
          },
        ],
      },
    ],
  };
}

/** "Tank", "Tank and Healer", "Tank, Healer and Melee DPS". */
const andList = (names: string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** An answer that replaces a menu of theirs: whatever it says, the menu goes. */
const cleared = (reply: string | ReplyMessage): ReplyMessage =>
  typeof reply === 'string' ? { content: reply, components: [] } : reply;

/** "Add a character": its name, in the parts the guild's game version has. */
function nameForm(id: string, guild: SignupGuild): ComponentReply {
  const lastNames = requiresLastName(guild.gameVersion);
  return {
    modal: {
      custom_id: id,
      title: 'Add your character',
      components: [
        nameField('first_name', lastNames ? 'First name' : 'Name'),
        ...(lastNames ? [nameField('last_name', 'Last name')] : []),
      ],
    },
  };
}

const nameField = (id: string, label: string) => ({
  type: 1,
  components: [
    {
      type: 4,
      custom_id: id,
      label,
      style: 1,
      min_length: 2,
      max_length: 12,
      required: true,
      placeholder: 'Letters only, as in the game',
    },
  ],
});

function noteForm(id: string, status: SignupStatus): ComponentReply {
  return {
    modal: {
      custom_id: id,
      title: status === 'LATE' ? 'Late: a note for the organisers' : 'Tentative: a note',
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: 'note',
              label: 'A note for the organisers (optional)',
              style: 2,
              max_length: MAX_NOTE_LENGTH,
              required: false,
              placeholder:
                status === 'LATE' ? 'e.g. I’ll be there 30 minutes late' : 'e.g. Depends on work',
            },
          ],
        },
      ],
    },
  };
}

function done(event: EventRow, status: SignupStatus, characterName: string, role: Role): string {
  const as = `**${characterName}** (${ROLE_EMOJI[role]} ${ROLE_NAMES[role]})`;
  switch (status) {
    case 'LATE':
      return `⏰ You are signed up for **${event.title}** as ${as}, arriving late.`;
    case 'TENTATIVE':
      return `❔ You are tentatively signed up for **${event.title}** as ${as}.`;
    default:
      return `✅ You are signed up for **${event.title}** as ${as}.`;
  }
}

const describeCharacter = (option: CharacterOption, current: boolean, main: boolean): string =>
  [
    current ? 'Signed up now' : '',
    main ? 'Main spec' : '',
    option.class,
    option.inGuild ? '' : 'not in the guild yet',
  ]
    .filter((part) => part !== '')
    .join(' · ')
    .slice(0, 100);

/**
 * The roles to offer for a character, its main spec first: what it mostly plays is the first to
 * pick. A character whose roles nobody has set is offered all of them.
 */
const rolesToOffer = (option: CharacterOption): Role[] => {
  const playable =
    option.roles.length > 0 ? ALL_ROLES.filter((role) => option.roles.includes(role)) : ALL_ROLES;
  return option.mainSpec !== null && playable.includes(option.mainSpec)
    ? [option.mainSpec, ...playable.filter((role) => role !== option.mainSpec)]
    : playable;
};

const statusSuffix = (status: SignupStatus): string =>
  status === 'LATE' ? ' (late)' : status === 'TENTATIVE' ? ' (tentative)' : '';

/** The `type:` option: characters unless it says members. */
const kindOption = (value: string | undefined) => (isEventKind(value) ? value : 'CHARACTERS');

const faction = (guild: SignupGuild) => (guild.faction === 'ALLIANCE' ? 'Alliance' : 'Horde');

/** The Discord names stored with a player that is new: its account name, and its nick here. */
function discordNamesOf(interaction: DiscordInteraction): {
  username?: string;
  displayName: string | null;
} {
  const user = interaction.member?.user ?? interaction.user;
  return {
    username: user?.username,
    displayName: interaction.member?.nick ?? user?.global_name ?? null,
  };
}

function invokerOf(interaction: DiscordInteraction): Invoker | null {
  const id = getInvokerId(interaction);
  if (!id) return null;
  const user = interaction.member?.user ?? interaction.user;
  return {
    id,
    discordUserId: id,
    name: interaction.member?.nick ?? user?.global_name ?? user?.username ?? 'Unknown',
    roleIds: interaction.member?.roles,
  };
}

function explain(error: unknown): string {
  if (error instanceof HttpException) return error.message;
  throw error;
}
