import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { GuildAccessService } from '../auth/guild-access.service';
import type { SessionUser } from '../auth/auth.types';
import { siteOrigin } from '../config/site-origin';
import { McpToolRegistry, toolResult } from '../mcp/mcp-tool-registry';
import { PluginsService, type PluginInput } from '../plugins/plugins.service';
import { MAX_RAIDS } from './raids';
import { eventPageUrl } from './signup-links';
import { SignupUserEventsService } from './signup-user-events.service';
import { MAX_TEAMS } from './teams';

const guildId = z.string().describe('The guild id, from list_guilds');

const raidSize = z.union([z.literal(5), z.literal(10), z.literal(20), z.literal(40)]);
const teams = z.number().int().min(1).max(MAX_TEAMS);
const LOOT_SYSTEM_ID =
  "A Loot System plugin's id (list_plugins, kind LOOT_SYSTEM), whose soft-reserves on softres.it it uses";

/** The raids after an event's first one, as the tools take them (raids.ts). */
const moreRaids = z
  .array(
    z.object({
      location: z.string().describe('The raid or dungeon: what tells the raids apart'),
      raidSize: raidSize.optional().describe('5, 10, 20 or 40 (default)'),
      teams: teams.optional().describe('How many teams it is split into; default 1'),
      lootSystemId: z.string().uuid().optional().describe(`${LOOT_SYSTEM_ID}. Left out: none`),
    }),
  )
  .max(MAX_RAIDS - 1);

/** What the tools call `lootSystemId` is the website's `lootPluginId`, null for none. */
const raidsInput = (raids: z.infer<typeof moreRaids>) =>
  raids.map(({ lootSystemId, ...raid }) => ({ ...raid, lootPluginId: lootSystemId ?? null }));

/** A Recurring Event's fields, all optional (an update changes only the ones given). */
const recurringFields = {
  name: z
    .string()
    .optional()
    .describe('The plugin\'s name in the Plugins tab; default "Recurring Event"'),
  channel: z
    .object({ serverId: z.string(), channelId: z.string() })
    .optional()
    .describe('Where it posts, from list_channels. Every other message there is deleted each week'),
  title: z.string().optional().describe('The event\'s name, e.g. "Naxxramas"'),
  description: z.string().optional().describe('Shown on the sign-up post (Discord markdown)'),
  location: z.string().optional().describe('The raid or dungeon, or any place'),
  type: z
    .enum(['CHARACTERS', 'MEMBERS'])
    .optional()
    .describe('CHARACTERS: people sign up with a character and role. MEMBERS: as themselves'),
  raidSize: raidSize
    .optional()
    .describe('How many people each event is for (CHARACTERS events): 5, 10, 20 or 40'),
  teams: teams.optional().describe('How many teams each event is split into from the start'),
  lootSystemId: z
    .string()
    .uuid()
    .nullable()
    .optional()
    .describe(`${LOOT_SYSTEM_ID}; null for none`),
  moreRaids: moreRaids
    .optional()
    .describe(
      "The raids after the first, for a night with several (Onyxia's Lair with everyone, then Barrow Deeps in two teams): location, raidSize, teams and lootSystemId above are the first one's. It replaces the whole list; [] for one raid only",
    ),
  eventWeekday: z
    .number()
    .int()
    .min(1)
    .max(7)
    .optional()
    .describe("The event's day: 1 Monday … 7 Sunday. Each post is for the next one"),
  eventTime: z.string().optional().describe("The event's start, HH:mm"),
  eventTimezone: z
    .string()
    .optional()
    .describe("The event time's zone: ST (server time, default), an IANA zone or an offset"),
  postWeekday: z
    .number()
    .int()
    .min(1)
    .max(7)
    .optional()
    .describe('When it archives the open events and posts the next one: 1 Monday … 7 Sunday'),
  postTime: z.string().optional().describe('HH:mm, on postWeekday'),
  scheduleTimezone: z
    .string()
    .optional()
    .describe("postWeekday/postTime's zone: ST (server time, default), an IANA zone or an offset"),
};
type RecurringFields = {
  [K in keyof typeof recurringFields]?: z.infer<(typeof recurringFields)[K]>;
};

/** The event a Recurring Event posts (its config), from the tool's fields over what it had. */
const recurringConfig = (fields: RecurringFields, current: Record<string, unknown> = {}) => ({
  ...current,
  ...(fields.channel && { serverId: fields.channel.serverId, channelId: fields.channel.channelId }),
  ...(fields.title !== undefined && { title: fields.title }),
  ...(fields.description !== undefined && { description: fields.description }),
  ...(fields.location !== undefined && { location: fields.location }),
  ...(fields.type !== undefined && { kind: fields.type }),
  ...(fields.raidSize !== undefined && { raidSize: fields.raidSize }),
  ...(fields.teams !== undefined && { teams: fields.teams }),
  ...(fields.lootSystemId !== undefined && { lootPluginId: fields.lootSystemId }),
  ...(fields.moreRaids !== undefined && { raids: raidsInput(fields.moreRaids) }),
  ...(fields.eventWeekday !== undefined && { weekday: fields.eventWeekday }),
  ...(fields.eventTime !== undefined && { time: fields.eventTime }),
  ...(fields.eventTimezone !== undefined && { timezone: fields.eventTimezone }),
});

/**
 * Event sign-ups in the MCP server (`/api/mcp`): list, read and create events and save their raid
 * setup, with the same rules as the backoffice (`SignupUserEventsService`). Registered from here
 * so the sign-up feature stays removable on its own: without `src/signup/`, the MCP server just
 * lacks these.
 */
@Injectable()
export class SignupMcpTools implements OnModuleInit {
  private readonly origin: string;

  constructor(
    private readonly registry: McpToolRegistry,
    private readonly userEvents: SignupUserEventsService,
    config: ConfigService,
    private readonly plugins: PluginsService,
    private readonly guildAccess: GuildAccessService,
  ) {
    this.origin = siteOrigin(config);
  }

  onModuleInit(): void {
    this.registry.add((server, user) => this.register(server, user));
  }

  register(server: McpServer, user: SessionUser): void {
    server.registerTool(
      'list_events',
      {
        title: 'List sign-up events',
        description:
          "A guild's sign-up events (raids and other events people sign up to), with sign-up counts. view: upcoming (default, soonest first), past or archived. Members of the guild.",
        inputSchema: {
          guildId,
          view: z.enum(['upcoming', 'past', 'archived']).optional(),
          q: z.string().optional().describe('Archived only: words in the title'),
        },
        annotations: { readOnlyHint: true },
      },
      (args) =>
        toolResult(() => this.userEvents.list(user, args.guildId, { view: args.view, q: args.q })),
    );

    server.registerTool(
      'get_event',
      {
        title: 'Get sign-up event',
        description:
          "One event: its details, who signed up (each sign-up's id, player's Discord id and name, character with class and level, role, status, and team, group and place in the raid setup, group null on the bench), the raid roles, its teams when it is split (teams[]: each one's setup post and raid roles) and assignments (each with its raid and team). raids[] lists every raid it has, in order: one, unless a night has several (Onyxia's Lair, then Barrow Deeps), each with its location, raidSize, soft-reserves, teams and places (who is where in its groups); the location, raidSize, loot, teams and the sign-ups' own places are the first one's. Members of the guild.",
        inputSchema: { guildId, eventId: z.string() },
        annotations: { readOnlyHint: true },
      },
      (args) => toolResult(() => this.userEvents.get(user, args.guildId, args.eventId)),
    );

    server.registerTool(
      'save_raid_setup',
      {
        title: 'Save raid setup',
        description:
          "Saves an event's raid setup (who is in which group) without posting it in Discord. groups[0] is group 1: each group lists sign-up ids (entries[].id from get_event) in place order, and everyone else in that team goes to the bench. It replaces that team's whole setup (team 1 unless given; an event is split into teams on the website, and get_event lists them); the other teams stay, and someone placed here is taken out of theirs. On an event with several raids it is one raid's (raid 1 unless given; get_event's raids[].raid): the same person can be in each. The leader, assists and master looter stay as they are. A Characters event has as many groups of 5 as its raid size takes (raidSize / 5: 4 for a 20-man raid), in each team; a Members event one list (Invited) of any length. Absent sign-ups can't be placed. When that team's setup is already posted (get_event's teams[].setupPostUrl), saving edits that message, so it is refused unless updatePostedSetup is true. Officers and the event's owner. Returns the setup by name.",
        inputSchema: {
          guildId,
          eventId: z.string(),
          groups: z
            .array(z.array(z.string()))
            .describe(
              "Group 1 first: each group's sign-up ids in place order; [] for an empty group",
            ),
          updatePostedSetup: z
            .boolean()
            .optional()
            .describe('Only when the setup is posted in Discord: true to edit that message too'),
          team: z
            .number()
            .int()
            .optional()
            .describe(
              'Which team, when the event is split into teams (get_event teams[]); default 1',
            ),
          raid: z
            .number()
            .int()
            .optional()
            .describe('Which raid, when the event has several (get_event raids[].raid); default 1'),
        },
        annotations: { idempotentHint: true },
      },
      (args) =>
        toolResult(() =>
          this.userEvents.saveSetup(
            user,
            args.guildId,
            args.eventId,
            args.groups,
            args.updatePostedSetup === true,
            args.team ?? 1,
            args.raid ?? 1,
          ),
        ),
    );

    server.registerTool(
      'create_event',
      {
        title: 'Create sign-up event',
        description:
          "Creates an event people sign up to and posts it in Discord (in the guild's event channel unless a channel is given; or later, with publishDate). Date and time are in the guild's server time unless timezone is set. Officers and EventCreators; only Officers can post outside the event channel. Returns the event's id and page.",
        inputSchema: {
          guildId,
          title: z.string().describe('e.g. "Naxxramas"'),
          date: z.string().describe('YYYY-MM-DD'),
          time: z.string().describe('HH:mm, 24-hour'),
          inviteTime: z
            .string()
            .optional()
            .describe(
              'HH:mm: when raid invites start, before the event (the day before if later than its time). Shown on the post; GuildAssistant RaidSort can invite from then',
            ),
          description: z
            .string()
            .optional()
            .describe('Shown on the sign-up post (Discord markdown)'),
          location: z.string().optional().describe('The raid or dungeon, or any place'),
          type: z
            .enum(['CHARACTERS', 'MEMBERS'])
            .optional()
            .describe(
              'CHARACTERS (default): people sign up with a character and role, for raids. MEMBERS: people sign up as themselves.',
            ),
          timezone: z
            .string()
            .optional()
            .describe('An IANA zone (Europe/Paris) or offset (UTC+2); default: server time'),
          channel: z
            .object({ serverId: z.string(), channelId: z.string() })
            .optional()
            .describe('Where to post it, from list_channels; default: the event channel'),
          publishDate: z
            .string()
            .optional()
            .describe('Post it later instead of now: YYYY-MM-DD (with publishTime)'),
          publishTime: z.string().optional().describe('HH:mm'),
          raidSize: raidSize
            .optional()
            .describe(
              'How many people it is for (CHARACTERS events): 5, 10, 20 or 40 (default). The setup has as many groups of 5 as that takes (raidSize / 5), and its Autosort fills them',
            ),
          lootSystemId: z.string().uuid().optional().describe(`${LOOT_SYSTEM_ID}. Left out: none`),
          teams: teams
            .optional()
            .describe('How many teams it is split into from the start (CHARACTERS); default 1'),
          moreRaids: moreRaids
            .optional()
            .describe(
              "The raids after the first, for a night with several run with the same sign-ups (Onyxia's Lair with everyone, then Barrow Deeps in two teams): location, raidSize, teams and lootSystemId above are the first one's",
            ),
        },
      },
      ({ guildId: id, lootSystemId, moreRaids: more, ...body }) =>
        toolResult(async () => {
          const created = await this.userEvents.create(user, id, {
            ...body,
            ...(lootSystemId !== undefined && { lootPluginId: lootSystemId }),
            ...(more !== undefined && { raids: raidsInput(more) }),
          });
          const { guild } = await this.userEvents.context(user, id);
          return { ...created, url: eventPageUrl(this.origin, guild, created.id) };
        }),
    );

    // Recurring Events (a plugin kind of sign-ups): through PluginsService, the website's rules.
    server.registerTool(
      'create_recurring_event',
      {
        title: 'Create a Recurring Event',
        description:
          'Posts the same sign-up event every week (e.g. a raid night): each week, on postWeekday at postTime, it archives the events still open in its channel, deletes every other message there (pinned ones too) and posts the event for the next eventWeekday at eventTime. Its first run only posts (now with firstRun "now"). Officers only. It deletes messages on its own, so ask the user first and pass confirm: true only once they agreed.',
        inputSchema: {
          guildId,
          ...recurringFields,
          channel: recurringFields.channel.unwrap(),
          title: recurringFields.title.unwrap(),
          eventWeekday: recurringFields.eventWeekday.unwrap(),
          eventTime: recurringFields.eventTime.unwrap(),
          postWeekday: recurringFields.postWeekday.unwrap(),
          postTime: recurringFields.postTime.unwrap(),
          firstRun: z
            .string()
            .optional()
            .describe('"now", or yyyy-MM-ddTHH:mm in the schedule\'s zone; default: its schedule'),
          confirm: z
            .boolean()
            .describe('Must be true: the user agreed to a plugin that deletes messages weekly'),
        },
      },
      ({ guildId: id, confirm, firstRun, ...fields }) =>
        toolResult(async () => {
          await this.guildAccess.assertOfficer(user.id, id);
          const input: PluginInput = {
            kind: 'RECURRING_EVENT',
            name: fields.name,
            scheduleKind: 'WEEKLY',
            weekday: fields.postWeekday,
            timeOfDay: fields.postTime,
            timezone: fields.scheduleTimezone,
            config: recurringConfig(fields),
            firstRun,
            confirm,
          };
          return this.plugins.create(id, user.id, input);
        }),
    );

    server.registerTool(
      'update_recurring_event',
      {
        title: 'Change a Recurring Event',
        description:
          'Changes a Recurring Event (from list_plugins): any of its fields, only the ones given. The event it already posted stays as it is; the change applies from its next post. Officers only.',
        inputSchema: { pluginId: z.string(), ...recurringFields },
        annotations: { idempotentHint: true },
      },
      ({ pluginId, ...fields }) =>
        toolResult(async () => {
          const plugin = await this.plugins.get(pluginId);
          await this.guildAccess.assertOfficer(user.id, await this.plugins.guildIdOf(pluginId));
          if (plugin.kind !== 'RECURRING_EVENT') {
            throw new BadRequestException('That plugin is not a Recurring Event.');
          }
          const configChanged =
            fields.channel !== undefined ||
            fields.title !== undefined ||
            fields.description !== undefined ||
            fields.location !== undefined ||
            fields.type !== undefined ||
            fields.raidSize !== undefined ||
            fields.teams !== undefined ||
            fields.lootSystemId !== undefined ||
            fields.moreRaids !== undefined ||
            fields.eventWeekday !== undefined ||
            fields.eventTime !== undefined ||
            fields.eventTimezone !== undefined;
          const input: PluginInput = {
            ...(fields.name !== undefined && { name: fields.name }),
            ...(fields.postWeekday !== undefined && { weekday: fields.postWeekday }),
            ...(fields.postTime !== undefined && { timeOfDay: fields.postTime }),
            ...((fields.postWeekday !== undefined || fields.postTime !== undefined) && {
              scheduleKind: 'WEEKLY',
            }),
            ...(fields.scheduleTimezone !== undefined && { timezone: fields.scheduleTimezone }),
            ...(configChanged && { config: recurringConfig(fields, plugin.config) }),
          };
          return this.plugins.update(pluginId, input);
        }),
    );
  }
}
