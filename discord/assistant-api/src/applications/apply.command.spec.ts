import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { DiscordInteraction, ReplyMessage } from '../bot/discord-interaction.types';
import type { CacheService } from '../cache/cache.service';
import { ApplyCommand } from './apply.command';
import type { ApplicationDraft, ApplyService, SendResult } from './apply.service';

const options = (values: Record<string, string | boolean>) =>
  Object.entries(values).map(([name, value]) => ({ name, value }));
const command = (values: Record<string, string | boolean>): DiscordInteraction => ({
  type: 2,
  guild_id: 'server-1',
  member: { nick: 'Ana', user: { id: 'user-1', username: 'ana' } },
  data: { name: 'apply', options: options(values) },
});
const VALID = { 'character-name': 'shivan darkwhisp', 'primary-role': 'HEALER' };

describe('/apply', () => {
  let stored: Map<string, unknown>;
  let sent: ApplicationDraft[];
  let problem: string | null;
  let answer: SendResult;
  let sendGate: Promise<void>;
  let apply: ApplyCommand;

  beforeEach(() => {
    stored = new Map();
    sent = [];
    problem = null;
    answer = { sent: true, summary: 'Posted.' };
    sendGate = Promise.resolve();
    const applying = {
      guildOfServer: async (id: string) =>
        id === 'server-1' ? { id: 'g1', name: 'Relic Hunters' } : null,
      check: async () => problem,
      send: async (draft: ApplicationDraft) => {
        await sendGate;
        sent.push(draft);
        return answer;
      },
    } as unknown as ApplyService;
    const cache = {
      get: async (key: string) => stored.get(key),
      set: async (key: string, value: unknown) => void stored.set(key, value),
      delete: async (key: string) => void stored.delete(key),
    } as unknown as CacheService;
    apply = new ApplyCommand(applying, cache);
  });

  /** The answer when it is only text: a refusal, with no button. */
  const textOf = async (interaction: DiscordInteraction): Promise<string> => {
    const reply = await apply.apply(interaction);
    assert.ok(typeof reply === 'string');
    return reply;
  };
  /** The custom id of the Send button in a reply. */
  const buttonOf = (reply: unknown): string =>
    ((reply as ReplyMessage).components as any)[0].components[0].custom_id;
  const press = (customId: string): Promise<ReplyMessage> => {
    const reply = apply.send({ type: 3, data: { name: '', custom_id: customId } });
    assert.ok(typeof reply === 'object' && 'defer' in reply && reply.defer === 'update');
    return reply.work() as Promise<ReplyMessage>;
  };

  it('first reminds them of the gear and spec, and sends nothing', async () => {
    const reply = await apply.apply(command(VALID));
    assert.ok(typeof reply === 'object');
    assert.match(
      reply.content ?? '',
      /\*\*Shivan Darkwhisp\*\* is logged out in the gear and spec/,
    );
    assert.match(reply.content ?? '', /Everyone in the guild will see/);
    assert.deepEqual(sent, []);
  });

  it('sends what was typed when they press the button', async () => {
    const reply = await apply.apply(
      command({ ...VALID, 'optional-role': 'TANK', referral: '  Bo  ', private: true }),
    );
    assert.match((reply as ReplyMessage).content ?? '', /as Healer, also Tank/);
    assert.match((reply as ReplyMessage).content ?? '', /Only the officers will see/);
    assert.deepEqual(await press(buttonOf(reply)), { content: 'Posted.', components: [] });
    assert.deepEqual(sent, [
      {
        guildId: 'g1',
        applicant: { discordUserId: 'user-1', username: 'ana', displayName: 'Ana' },
        name: { firstName: 'Shivan', lastName: 'Darkwhisp' },
        primaryRole: 'HEALER',
        optionalRole: 'TANK',
        referral: 'Bo',
        isPrivate: true,
      },
    ]);
  });

  it('leaves the options out as public, with no second role or referral', async () => {
    await press(buttonOf(await apply.apply(command(VALID))));
    const [{ optionalRole, referral, isPrivate }] = sent;
    assert.deepEqual([optionalRole, referral, isPrivate], [null, null, false]);
  });

  it('takes the name with a dash too, and refuses one that is no name', async () => {
    await press(
      buttonOf(await apply.apply(command({ ...VALID, 'character-name': 'Shivan-Darkwhisp' }))),
    );
    assert.deepEqual(sent[0].name, { firstName: 'Shivan', lastName: 'Darkwhisp' });
    assert.match(
      await textOf(command({ ...VALID, 'character-name': 'Shivan 2' })),
      /not a character name/,
    );
  });

  it('sends once, however often the button is pressed', async () => {
    const id = buttonOf(await apply.apply(command(VALID)));
    let open = () => undefined as void;
    sendGate = new Promise((resolve) => (open = resolve));
    const first = press(id);
    assert.match((await press(id)).content ?? '', /being sent/);
    open();
    await first;
    assert.match((await press(id)).content ?? '', /expired/);
    assert.equal(sent.length, 1);
  });

  it('keeps the button when sending again may work, and not when it cannot', async () => {
    const id = buttonOf(await apply.apply(command(VALID)));
    answer = { sent: false, problem: 'The armory is down.', retry: true };
    const again = await press(id);
    assert.equal(again.content, 'The armory is down.');
    assert.equal(buttonOf(again), id);
    answer = { sent: false, problem: 'It is someone else’s.', retry: false };
    assert.deepEqual(await press(id), { content: 'It is someone else’s.', components: [] });
    assert.equal(stored.size, 0);
  });

  it('says at once what is wrong, keeping nothing', async () => {
    problem = 'There is an open application already.';
    assert.equal(await apply.apply(command(VALID)), problem);
    assert.match(await textOf({ ...command(VALID), guild_id: 'other' }), /not linked to a guild/);
    assert.match(await textOf({ ...command(VALID), guild_id: undefined }), /Discord server/);
    assert.match(await textOf(command({ ...VALID, 'primary-role': 'JESTER' })), /Pick your roles/);
    assert.equal(stored.size, 0);
  });
});
