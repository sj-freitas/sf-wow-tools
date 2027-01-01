import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import type { Role } from '@prisma/client';
import { DateTime } from 'luxon';
import type { DiscordInteraction, ReplyMessage } from '../bot/discord-interaction.types';
import type { ClassEmojiService } from '../discord/class-emojis.service';
import type { SignupAccessService } from './signup-access.service';
import type { Criteria } from './signup-criteria';
import type { CharacterOption, SignupChoice, SignupEntriesService } from './signup-entries.service';
import type { EventRow, SignupEventsService, SignupGuild } from './signup-events.service';
import type { JoinResult, SignupJoinService } from './signup-join.service';
import { PREFIX, compactId, customId, roleCode, statusCode } from './signup-ids';
import type { SignupViewer } from './signup-rules';
import { SignupCommand } from './signup.command';
import { nextHalfHourIn, todayIn } from './signup-time';

const EVENT_ID = '0b6f3c2e-5d4a-4f1b-9c8d-7e6f5a4b3c2d';
const HEALER_ID = 'f0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';
const HYBRID_ID = 'a0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f';
const ID = compactId(EVENT_ID);

const GUILD: SignupGuild = {
  id: 'guild-1',
  name: 'Relic Hunters',
  gameVersion: 'Forever',
  region: 'EU',
  realm: 'RP',
  faction: 'ALLIANCE',
  officerRoleId: 'officer-role',
  servers: [{ discordId: 'server-1', isMain: true }],
};

const CHARACTERS: CharacterOption[] = [
  {
    id: HEALER_ID,
    name: 'Tearyn',
    class: 'Priest',
    roles: ['HEALER'],
    // The only role it plays, so it is its main spec whether anyone said so or not.
    mainSpec: 'HEALER',
    level: 60,
    inGuild: true,
    criteriaReason: null,
  },
  {
    id: HYBRID_ID,
    name: 'Darkshivan',
    class: 'Druid',
    roles: ['TANK', 'HEALER'],
    // Plays both and nobody has said which it mains.
    mainSpec: null,
    level: 60,
    inGuild: false,
    criteriaReason: null,
  },
];

/** No sign-up criteria: what every event had before they existed. */
const NO_CRITERIA: Criteria = {
  minLevel: null,
  allowedFlags: [],
  excludedFlags: [],
  guildFlags: [],
};

function makeEvent(over: Partial<EventRow> = {}): EventRow {
  return {
    id: EVENT_ID,
    guildId: GUILD.id,
    kind: 'CHARACTERS',
    title: 'Naxxramas',
    description: '',
    location: '',
    startsAt: new Date(Date.now() + 86_400_000),
    invitesAt: null,
    timezone: 'Europe/Paris',
    serverId: 'server-1',
    channelId: 'channel-1',
    messageId: 'message-1',
    discordPostId: 'message-1',
    createdByDiscordId: 'owner',
    createdByName: 'Owner',
    lockMode: 'AUTO',
    closedShown: false,
    setupMessageId: null,
    setupMentions: false,
    setupShowsBench: false,
    pluginKey: null,
    pluginAutoRun: true,
    archivedAt: null,
    publishAt: null,
    publishError: null,
    leaderDiscordUserId: null,
    masterLooterDiscordUserId: null,
    blessings: null,
    minLevel: null,
    allowedAttributeIds: [],
    excludedAttributeIds: [],
    raidSize: 40,
    lootPluginId: null,
    lootSheetId: null,
    lootSheet: null,
    lootUrl: null,
    lootUrlText: '',
    lootReminderMessageId: null,
    lootReminderContent: null,
    lootReminderFinal: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    entries: [],
    teams: [],
    raids: [],
    ...over,
  };
}

const interaction = (
  customIdValue: string,
  over: Partial<NonNullable<DiscordInteraction['data']>> = {},
): DiscordInteraction => ({
  type: 3,
  guild_id: 'server-1',
  member: { roles: [], user: { id: 'user-1', username: 'user', global_name: 'User One' } },
  data: { name: '', custom_id: customIdValue, ...over },
});

interface Menu {
  custom_id: string;
  options: {
    label: string;
    value: string;
    default?: boolean;
    description: string;
    emoji?: { id: string; name: string };
  }[];
}
/** The select menu in the first row of a private reply. */
const menuOf = (message: { components?: unknown[] }): Menu =>
  (message.components as { components: Menu[] }[])[0].components[0];

interface Button {
  label: string;
  custom_id?: string;
  url?: string;
}
/** The buttons of a private reply's last row (Add a character, and the website's links). */
const buttonsOf = (message: { components?: unknown[] }): Button[] => {
  const rows = message.components as { components: Button[] }[];
  return rows[rows.length - 1].components;
};

/** A modal's fields, one per row. */
const fieldsOf = (modal: { components: unknown[] }) =>
  (modal.components as { components: { custom_id: string; label: string }[] }[]).map((row) => ({
    custom_id: row.components[0].custom_id,
    label: row.components[0].label,
  }));

const commandInteraction = (options: Record<string, string>): DiscordInteraction => ({
  type: 2,
  guild_id: 'server-1',
  member: { roles: [], user: { id: 'user-1', username: 'user' } },
  data: {
    name: 'create-event',
    options: Object.entries(options).map(([name, value]) => ({ name, value })),
  },
});

describe('SignupCommand', () => {
  let event: EventRow;
  let viewer: SignupViewer;
  let settings: { channelServerId: string | null; channelId: string | null };
  let created: { channel: unknown; startsAt: Date } | null;
  let signUps: SignupChoice[];
  let statuses: { status: string; note?: string }[];
  let lastPerson: { isOfficer?: boolean } | null = null;
  let characters: CharacterOption[];
  let criteria: Criteria;
  let canAddCharacters: boolean;
  let added: { firstName: string; lastName: string }[];
  let rolesSet: { characterId: string; roles: Role[] }[];
  let rolesProblem: string | null;
  let joinResult: JoinResult;
  let command: SignupCommand;

  beforeEach(() => {
    event = makeEvent();
    characters = CHARACTERS;
    criteria = NO_CRITERIA;
    viewer = { discordId: 'user-1', isOfficer: false, isEventCreator: false };
    canAddCharacters = true;
    added = [];
    rolesSet = [];
    rolesProblem = null;
    joinResult = {
      added: true,
      summary: '**Tearyn** is on Relic Hunters’s roster: Human Priest, level 60.',
      // A Priest plays one role in this guild's version, so there is nothing to ask.
      character: { id: HEALER_ID, roles: ['HEALER'], canPlay: ['HEALER'] },
    };
    settings = { channelServerId: 'server-1', channelId: 'events' };
    created = null;
    signUps = [];
    statuses = [];
    const events = {
      origin: 'https://site.test',
      findGuildOfServer: () => Promise.resolve(GUILD),
      findGuild: () => Promise.resolve(GUILD),
      getSettings: () => Promise.resolve(settings),
      loadById: () => Promise.resolve(event),
      peek: () =>
        Promise.resolve({
          kind: event.kind,
          lockMode: event.lockMode,
          startsAt: event.startsAt,
          archivedAt: event.archivedAt,
          hasCharacter: event.entries.some((entry) => entry.characterId),
        }),
      create: (_g: unknown, _c: unknown, input: { startsAt: Date }, channel: unknown) => {
        created = { channel, startsAt: input.startsAt };
        return Promise.resolve(makeEvent());
      },
      criteriaFor: () => Promise.resolve(criteria),
    } as unknown as SignupEventsService;
    const entries = {
      characterOptions: () => Promise.resolve(characters),
      signUp: (_e: unknown, _g: unknown, person: { isOfficer?: boolean }, choice: SignupChoice) => {
        signUps.push(choice);
        lastPerson = person;
        const name = CHARACTERS.find((c) => c.id === choice.characterId)?.name ?? '?';
        return Promise.resolve({ characterName: name });
      },
      setStatus: (_e: unknown, _p: unknown, status: string, note?: string) => {
        statuses.push({ status, note });
        return Promise.resolve('updated');
      },
    } as unknown as SignupEntriesService;
    const access = {
      forDiscordMember: () => Promise.resolve(viewer),
    } as unknown as SignupAccessService;
    const classEmojis = {
      forGame: () =>
        Promise.resolve((className: string | null) =>
          className === 'Druid' ? { id: '42', name: 'c_druid_ff7c0a' } : null,
        ),
    } as unknown as ClassEmojiService;
    const joining = {
      canAdd: () => canAddCharacters,
      addFromArmory: (_g: unknown, _p: unknown, typed: { firstName: string; lastName: string }) => {
        added.push(typed);
        return Promise.resolve(joinResult);
      },
      setRoles: (_g: unknown, characterId: string, roles: Role[]) => {
        rolesSet.push({ characterId, roles });
        return Promise.resolve(rolesProblem);
      },
    } as unknown as SignupJoinService;
    command = new SignupCommand(events, entries, access, classEmojis, joining);
  });

  describe('/create-event', () => {
    const OPTIONS = { name: 'Naxx', date: '2030-10-20', time: '20:00' };

    it('refuses members who are neither Officers nor EventCreators', async () => {
      assert.match(await command.createEvent(commandInteraction(OPTIONS)), /Only Officers/);
      assert.equal(created, null);
    });

    it('posts in the event channel, reading the time as server time', async () => {
      viewer = { ...viewer, isEventCreator: true };
      assert.match(await command.createEvent(commandInteraction(OPTIONS)), /Event created/);
      assert.deepEqual(created?.channel, { serverId: 'server-1', channelId: 'events' });
      // 20:00 in Paris in October 2030 (summer time) is 18:00 UTC.
      assert.equal(created?.startsAt.toISOString(), '2030-10-20T18:00:00.000Z');
    });

    it('lets only Officers pick another channel', async () => {
      viewer = { ...viewer, isEventCreator: true };
      const elsewhere = commandInteraction({ ...OPTIONS, channel: 'general' });
      assert.match(await command.createEvent(elsewhere), /outside <#events>/);
      viewer = { ...viewer, isOfficer: true };
      assert.match(await command.createEvent(elsewhere), /Event created/);
      assert.deepEqual(created?.channel, { serverId: 'server-1', channelId: 'general' });
    });

    it("is today, in the event's timezone, when no date is given", async () => {
      viewer = { ...viewer, isEventCreator: true };
      const withoutDate = { name: OPTIONS.name, time: OPTIONS.time };
      assert.match(await command.createEvent(commandInteraction(withoutDate)), /Event created/);
      const local = DateTime.fromJSDate(created!.startsAt, { zone: 'Europe/Paris' });
      assert.equal(local.toFormat('yyyy-MM-dd HH:mm'), `${todayIn('Europe/Paris')} 20:00`);
    });

    it('starts at the next full or half hour when no time is given', async () => {
      viewer = { ...viewer, isEventCreator: true };
      assert.match(
        await command.createEvent(commandInteraction({ name: OPTIONS.name })),
        /Event created/,
      );
      const local = DateTime.fromJSDate(created!.startsAt, { zone: 'Europe/Paris' });
      const soon = nextHalfHourIn('Europe/Paris');
      assert.equal(local.toFormat('yyyy-MM-dd HH:mm'), `${soon.date} ${soon.time}`);
    });

    it('explains a bad date or timezone', async () => {
      viewer = { ...viewer, isEventCreator: true };
      assert.match(
        await command.createEvent(commandInteraction({ ...OPTIONS, date: '20/10/2030' })),
        /YYYY-MM-DD/,
      );
      assert.match(
        await command.createEvent(commandInteraction({ ...OPTIONS, timezone: 'Mars' })),
        /Unknown timezone/,
      );
    });
  });

  describe('signing up', () => {
    const pickValue = (characterId: string, role: string) =>
      `${compactId(characterId)}.${roleCode(role as never)}`;

    it('answers "thinking" at once, then one menu of each character in each role it plays', async () => {
      event = makeEvent({
        entries: [
          {
            discordUserId: 'user-1',
            characterId: HYBRID_ID,
            role: 'HEALER',
          } as EventRow['entries'][0],
        ],
      });
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      assert.equal(reply.defer, 'reply');
      const menu = menuOf((await reply.work()) as ReplyMessage);
      assert.equal(menu.custom_id, customId(PREFIX.pick, ID, statusCode('AVAILABLE')));
      assert.deepEqual(
        menu.options.map((option) => [option.label, option.value]),
        [
          ['Tearyn · 💚 Healer', pickValue(HEALER_ID, 'HEALER')],
          ['Darkshivan · 🛡️ Tank', pickValue(HYBRID_ID, 'TANK')],
          ['Darkshivan · 💚 Healer', pickValue(HYBRID_ID, 'HEALER')],
        ],
      );
      // Nothing preselected (Discord ignores re-picking it); the current choice says so.
      assert.ok(menu.options.every((option) => !option.default));
      assert.equal(menu.options[2].description, 'Signed up now · Druid · not in the guild yet');
      // The class colour dot, where the class has one.
      assert.deepEqual(menu.options[1].emoji, { id: '42', name: 'c_druid_ff7c0a' });
      assert.equal(menu.options[0].emoji, undefined);
    });

    it('offers each character’s main spec before its other roles', async () => {
      characters = [CHARACTERS[0], { ...CHARACTERS[1], mainSpec: 'HEALER' }];
      event = makeEvent({
        entries: [
          {
            discordUserId: 'user-1',
            characterId: HEALER_ID,
            role: 'HEALER',
          } as EventRow['entries'][0],
        ],
      });
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const menu = menuOf((await reply.work()) as ReplyMessage);
      assert.deepEqual(
        menu.options.map((option) => option.label),
        ['Tearyn · 💚 Healer', 'Darkshivan · 💚 Healer', 'Darkshivan · 🛡️ Tank'],
      );
      assert.equal(menu.options[1].description, 'Main spec · Druid · not in the guild yet');
    });

    it('signs up a lone character that plays one role, with no menu to pick from', async () => {
      characters = [CHARACTERS[0]];
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const answer = await reply.work();
      assert.equal(typeof answer, 'string');
      assert.match(answer as string, /signed up for \*\*Naxxramas\*\* as \*\*Tearyn\*\*/);
      assert.deepEqual(signUps, [{ characterId: HEALER_ID, role: 'HEALER', status: 'AVAILABLE' }]);
    });

    it('signs a lone character up as its main spec, and offers the menu to change the role', async () => {
      characters = [{ ...CHARACTERS[1], mainSpec: 'HEALER' }];
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const answer = (await reply.work()) as ReplyMessage;
      assert.deepEqual(signUps, [{ characterId: HYBRID_ID, role: 'HEALER', status: 'AVAILABLE' }]);
      assert.match(answer.content ?? '', /as \*\*Darkshivan\*\*.*\n-# Pick another/s);
      const menu = menuOf(answer);
      assert.deepEqual(
        menu.options.map((option) => [option.label, option.description]),
        [
          ['Darkshivan · 💚 Healer', 'Signed up now · Main spec · Druid · not in the guild yet'],
          ['Darkshivan · 🛡️ Tank', 'Druid · not in the guild yet'],
        ],
      );
    });

    it('never signs anyone up without asking once they have answered', async () => {
      characters = [CHARACTERS[0]];
      event = makeEvent({
        entries: [
          {
            discordUserId: 'user-1',
            characterId: HEALER_ID,
            role: 'HEALER',
          } as EventRow['entries'][0],
        ],
      });
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const menu = menuOf((await reply.work()) as ReplyMessage);
      assert.deepEqual(signUps, []);
      assert.deepEqual(
        menu.options.map((option) => option.description),
        ['Signed up now · Main spec · Priest'],
      );
    });

    it('offers Add a character when there is none, and asks for the name in a form', async () => {
      characters = [];
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const message = (await reply.work()) as ReplyMessage;
      assert.match(message.content ?? '', /Press \*\*Add a character\*\*/);
      const buttons = buttonsOf(message);
      // Nothing points at the website: adding it here is the whole way in.
      assert.deepEqual(
        buttons.map((button) => button.label),
        ['Add a character'],
      );
      assert.equal(buttons[0].custom_id, customId(PREFIX.add, ID, statusCode('AVAILABLE')));
      const form = await command.addCharacter(interaction(buttons[0].custom_id ?? ''));
      assert.ok(typeof form === 'object' && 'modal' in form);
      // Forever has last names, so the form asks for both parts.
      assert.deepEqual(fieldsOf(form.modal), [
        { custom_id: 'first_name', label: 'First name' },
        { custom_id: 'last_name', label: 'Last name' },
      ]);
    });

    it('leaves Add a character out where the version has no armory to ask', async () => {
      characters = [];
      canAddCharacters = false;
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const message = (await reply.work()) as ReplyMessage;
      assert.match(message.content ?? '', /Add one on the website/);
      assert.deepEqual(
        buttonsOf(message).map((button) => button.label),
        ['Add on the website'],
      );
    });

    it('adds the character the name belongs to, and signs up with it at once', async () => {
      characters = [];
      const submitted = command.addCharacterName(
        interaction(customId(PREFIX.add, ID, statusCode('AVAILABLE')), {
          components: [
            { components: [{ custom_id: 'first_name', value: 'Tearyn' }] },
            { components: [{ custom_id: 'last_name', value: 'Lightwell' }] },
          ],
        }),
      );
      assert.ok(typeof submitted === 'object' && 'defer' in submitted);
      // Added first, then the menu is built again — now with the character it just created.
      characters = [CHARACTERS[0]];
      const answer = await submitted.work();
      assert.deepEqual(added, [{ firstName: 'Tearyn', lastName: 'Lightwell' }]);
      assert.equal(typeof answer, 'string');
      assert.match(answer as string, /is on Relic Hunters’s roster/);
      assert.match(answer as string, /signed up for \*\*Naxxramas\*\* as \*\*Tearyn\*\*/);
      assert.deepEqual(signUps, [{ characterId: HEALER_ID, role: 'HEALER', status: 'AVAILABLE' }]);
    });

    it('asks which roles a character plays when its class can play several', async () => {
      characters = [];
      joinResult = {
        added: true,
        summary: '**Darkshivan** is on Relic Hunters’s roster: Night Elf Druid, level 60 · PuG.',
        character: { id: HYBRID_ID, roles: ['HEALER'], canPlay: ['TANK', 'HEALER'] },
      };
      const submitted = command.addCharacterName(
        interaction(customId(PREFIX.add, ID, statusCode('AVAILABLE')), {
          components: [
            { components: [{ custom_id: 'first_name', value: 'Darkshivan' }] },
            { components: [{ custom_id: 'last_name', value: 'Moonfall' }] },
          ],
        }),
      );
      assert.ok(typeof submitted === 'object' && 'defer' in submitted);
      const asked = (await submitted.work()) as ReplyMessage;
      assert.match(asked.content ?? '', /Which roles do you play\?/);
      // Nobody is signed up until they have said what they play.
      assert.deepEqual(signUps, []);
      const menu = menuOf(asked);
      assert.equal(
        menu.custom_id,
        customId(PREFIX.roles, ID, statusCode('AVAILABLE'), compactId(HYBRID_ID)),
      );
      assert.deepEqual(
        menu.options.map((option) => [option.value, option.default ?? false]),
        [
          [roleCode('TANK'), false],
          // What the armory's talents say, ticked.
          [roleCode('HEALER'), true],
        ],
      );

      // They play both: the roles are saved and the menu follows, to pick which to sign up as.
      characters = [CHARACTERS[1]];
      const picked = command.pickRoles(
        interaction(menu.custom_id, { values: [roleCode('TANK'), roleCode('HEALER')] }),
      );
      assert.ok(typeof picked === 'object' && 'defer' in picked);
      assert.equal(picked.defer, 'update');
      const answer = (await picked.work()) as ReplyMessage;
      assert.deepEqual(rolesSet, [{ characterId: HYBRID_ID, roles: ['TANK', 'HEALER'] }]);
      assert.match(answer.content ?? '', /You play Tank and Healer\./);
      assert.equal(menuOf(answer).custom_id, customId(PREFIX.pick, ID, statusCode('AVAILABLE')));
      assert.deepEqual(signUps, []);
    });

    it('signs them up with the one role they ticked, without another menu', async () => {
      characters = [];
      joinResult = {
        added: true,
        summary: '**Darkshivan** is on Relic Hunters’s roster: Night Elf Druid, level 60 · PuG.',
        character: { id: HYBRID_ID, roles: ['TANK', 'HEALER'], canPlay: ['TANK', 'HEALER'] },
      };
      const submitted = command.addCharacterName(
        interaction(customId(PREFIX.add, ID, statusCode('AVAILABLE')), {
          components: [
            { components: [{ custom_id: 'first_name', value: 'Darkshivan' }] },
            { components: [{ custom_id: 'last_name', value: 'Moonfall' }] },
          ],
        }),
      );
      assert.ok(typeof submitted === 'object' && 'defer' in submitted);
      const asked = (await submitted.work()) as ReplyMessage;
      // Only Tank: the character plays one role from now on, so it is its main spec too.
      characters = [{ ...CHARACTERS[1], roles: ['TANK'], mainSpec: 'TANK' }];
      const picked = command.pickRoles(
        interaction(menuOf(asked).custom_id, { values: [roleCode('TANK')] }),
      );
      assert.ok(typeof picked === 'object' && 'defer' in picked);
      const answer = (await picked.work()) as ReplyMessage;
      assert.deepEqual(rolesSet, [{ characterId: HYBRID_ID, roles: ['TANK'] }]);
      assert.deepEqual(signUps, [{ characterId: HYBRID_ID, role: 'TANK', status: 'AVAILABLE' }]);
      assert.match(answer.content ?? '', /signed up for \*\*Naxxramas\*\* as \*\*Darkshivan\*\*/);
      // The menu it replaces goes with it.
      assert.deepEqual(answer.components, []);
    });

    it('says why roles were not saved, and signs nobody up', async () => {
      characters = [];
      rolesProblem = 'That character is not on Relic Hunters’s roster.';
      const picked = command.pickRoles(
        interaction(customId(PREFIX.roles, ID, statusCode('AVAILABLE'), compactId(HYBRID_ID)), {
          values: [roleCode('TANK')],
        }),
      );
      assert.ok(typeof picked === 'object' && 'defer' in picked);
      const answer = (await picked.work()) as ReplyMessage;
      assert.equal(answer.content, 'That character is not on Relic Hunters’s roster.');
      assert.deepEqual(signUps, []);
    });

    it('says why a name was not added, and signs nobody up', async () => {
      characters = [];
      joinResult = { added: false, problem: 'The armory has no Zed on RP.' };
      const submitted = command.addCharacterName(
        interaction(customId(PREFIX.add, ID, statusCode('AVAILABLE')), {
          components: [{ components: [{ custom_id: 'first_name', value: 'Zed' }] }],
        }),
      );
      assert.ok(typeof submitted === 'object' && 'defer' in submitted);
      const answer = (await submitted.work()) as ReplyMessage;
      assert.equal(answer.content, 'The armory has no Zed on RP.');
      assert.deepEqual(signUps, []);
    });

    it('the menu offers only the characters that meet the event’s criteria', async () => {
      criteria = { minLevel: 60, allowedFlags: [], excludedFlags: [], guildFlags: [] };
      characters = [
        { ...CHARACTERS[0], level: 58, criteriaReason: 'level 58, and the event needs level 60' },
        CHARACTERS[1],
      ];
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const menu = menuOf((await reply.work()) as ReplyMessage);
      assert.deepEqual(
        menu.options.map((option) => option.label),
        ['Darkshivan · 🛡️ Tank', 'Darkshivan · 💚 Healer'],
      );
    });

    it('says what the event asks for when none of their characters meets it', async () => {
      criteria = {
        minLevel: 60,
        allowedFlags: [{ id: 'a1', name: 'Main' }],
        excludedFlags: [],
        guildFlags: [{ id: 'a1', name: 'Main' }],
      };
      characters = CHARACTERS.map((character) => ({
        ...character,
        criteriaReason: 'not flagged, and the event needs Main',
      }));
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      const message = (await reply.work()) as ReplyMessage;
      assert.match(
        message.content ?? '',
        /Who can sign up to \*\*Naxxramas\*\*: Main, level 60 or higher\./,
      );
      // No menu: there is nothing to pick, only the links to the website.
      assert.equal((message.components as { components: unknown[] }[]).length, 1);
    });

    it('signs up with the character and role picked, in one step', async () => {
      const reply = command.pick(
        interaction(customId(PREFIX.pick, ID, statusCode('AVAILABLE')), {
          values: [pickValue(HYBRID_ID, 'TANK')],
        }),
      );
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      assert.equal(reply.defer, 'update');
      const result = (await reply.work()) as ReplyMessage;
      assert.deepEqual(signUps, [{ characterId: HYBRID_ID, role: 'TANK', status: 'AVAILABLE' }]);
      assert.match(result.content ?? '', /✅ .*Darkshivan.*Tank/);
      assert.deepEqual(result.components, []);
    });

    it('Late: the note form at once when they already have a character signed up', async () => {
      event = makeEvent({
        entries: [{ discordUserId: 'user-1', characterId: HEALER_ID } as EventRow['entries'][0]],
      });
      const reply = await command.late(interaction(customId(PREFIX.late, ID)));
      assert.ok(typeof reply === 'object' && 'modal' in reply);
      assert.equal(reply.modal.custom_id, customId(PREFIX.note, ID, statusCode('LATE')));
      const saved = command.saveNote(
        interaction(reply.modal.custom_id, {
          components: [{ components: [{ custom_id: 'note', value: '30 min late' }] }],
        }),
      );
      assert.ok(typeof saved === 'object' && 'defer' in saved);
      assert.equal(saved.defer, 'reply');
      await saved.work();
      assert.deepEqual(statuses, [{ status: 'LATE', note: '30 min late' }]);
    });

    it('Tentative without a character: the menu, then the form (opened at once), then saved', async () => {
      const menu = await command.tentative(interaction(customId(PREFIX.tentative, ID)));
      assert.ok(typeof menu === 'object' && 'defer' in menu);
      assert.equal(
        menuOf((await menu.work()) as ReplyMessage).custom_id,
        customId(PREFIX.pick, ID, statusCode('TENTATIVE')),
      );
      const form = command.pick(
        interaction(customId(PREFIX.pick, ID, statusCode('TENTATIVE')), {
          values: [pickValue(HEALER_ID, 'HEALER')],
        }),
      );
      assert.ok(typeof form === 'object' && 'modal' in form);
      assert.equal(
        form.modal.custom_id,
        customId(
          PREFIX.note,
          ID,
          statusCode('TENTATIVE'),
          compactId(HEALER_ID),
          roleCode('HEALER'),
        ),
      );
      const done = command.saveNote(
        interaction(form.modal.custom_id, {
          components: [{ components: [{ custom_id: 'note', value: 'maybe' }] }],
        }),
      );
      assert.ok(typeof done === 'object' && 'defer' in done);
      assert.equal(done.defer, 'update');
      await done.work();
      assert.deepEqual(signUps, [
        { characterId: HEALER_ID, role: 'HEALER', status: 'TENTATIVE', note: 'maybe' },
      ]);
    });

    it('Absent needs no character', async () => {
      const reply = command.absent(interaction(customId(PREFIX.absent, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      assert.match((await reply.work()) as string, /absent/);
      assert.deepEqual(statuses, [{ status: 'ABSENT', note: undefined }]);
    });

    it('refuses once the event is closed, and shows service refusals', async () => {
      event = makeEvent({ lockMode: 'LOCKED' });
      assert.equal(
        await command.late(interaction(customId(PREFIX.late, ID))),
        'Sign-ups for this event are closed.',
      );
      const join = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof join === 'object' && 'defer' in join);
      assert.match((await join.work()) as string, /closed/);

      event = makeEvent();
      const failing = command as unknown as { entries: { signUp: () => Promise<never> } };
      failing.entries.signUp = () => Promise.reject(new BadRequestException('Not yours.'));
      const reply = command.pick(
        interaction(customId(PREFIX.pick, ID, statusCode('AVAILABLE')), {
          values: [pickValue(HEALER_ID, 'HEALER')],
        }),
      );
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      assert.equal(await reply.work(), 'Not yours.');
    });
  });

  describe('a members event', () => {
    beforeEach(() => {
      event = makeEvent({ kind: 'MEMBERS' });
    });

    it('signs up as yourself, with no menu', async () => {
      const reply = command.join(interaction(customId(PREFIX.join, ID)));
      assert.ok(typeof reply === 'object' && 'defer' in reply);
      assert.match((await reply.work()) as string, /✅ You are signed up/);
      assert.deepEqual(statuses, [{ status: 'AVAILABLE', note: undefined }]);
      assert.equal(signUps.length, 0);
    });

    it('Late opens the note form straight away, even when not signed up yet', async () => {
      const reply = await command.late(interaction(customId(PREFIX.late, ID)));
      assert.ok(typeof reply === 'object' && 'modal' in reply);
      assert.equal(reply.modal.custom_id, customId(PREFIX.note, ID, statusCode('LATE')));
    });
  });

  it('/create-event takes the type, characters by default', async () => {
    viewer = { ...viewer, isEventCreator: true };
    let kind: unknown;
    const events = (command as unknown as { events: Record<string, unknown> }).events;
    events.create = (_g: unknown, _c: unknown, input: { kind?: string }) => {
      kind = input.kind;
      return Promise.resolve(makeEvent());
    };
    await command.createEvent(
      commandInteraction({ name: 'Social', date: '2030-10-20', time: '20:00', type: 'MEMBERS' }),
    );
    assert.equal(kind, 'MEMBERS');
    await command.createEvent(
      commandInteraction({ name: 'Raid', date: '2030-10-20', time: '20:00' }),
    );
    assert.equal(kind, 'CHARACTERS');
  });

  it('tells the sign-up whether you are an Officer (Officers get raid assist)', async () => {
    viewer = { ...viewer, isOfficer: true };
    const reply = command.pick(
      interaction(customId(PREFIX.pick, ID, statusCode('AVAILABLE')), {
        values: [`${compactId(HEALER_ID)}.${roleCode('HEALER')}`],
      }),
    );
    assert.ok(typeof reply === 'object' && 'defer' in reply);
    await reply.work();
    assert.equal(lastPerson?.isOfficer, true);
  });
});
