import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { raidOf, reserveOf, SoftresClient, softresAdminUrl, softresUrl } from './softres-client';

describe('softres.it client', () => {
  it('reads a reserve in either of its known shapes', () => {
    assert.deepEqual(reserveOf({ name: 'Shivan Darkwhisp', discord_id: '42', items: [1] }), {
      name: 'Shivan Darkwhisp',
      discordId: '42',
    });
    assert.deepEqual(reserveOf({ name: 'Merric', user: { discord_id: 7 } }), {
      name: 'Merric',
      discordId: '7',
    });
    assert.deepEqual(reserveOf({ name: 'Tearyn', discord_id: null }), {
      name: 'Tearyn',
      discordId: null,
    });
    assert.equal(reserveOf({ items: [1] }), null);
    assert.equal(reserveOf(null), null);
  });

  it('counts a sheet locked by hand or by its date', () => {
    const now = new Date('2026-12-23T19:00:00Z');
    const base = { id: 'Pdy839gb', reserves: [], auto_lock_at_raid_date: true };
    assert.equal(raidOf({ ...base, locked: true, raid_date: null }, now).locked, true);
    // 18:55Z has passed.
    assert.equal(raidOf({ ...base, locked: false, raid_date: 1798052100 }, now).locked, true);
    assert.equal(
      raidOf({ ...base, locked: false, raid_date: 1798052100 }, new Date('2026-12-23T18:00:00Z'))
        .locked,
      false,
    );
    assert.equal(
      raidOf({ ...base, auto_lock_at_raid_date: false, locked: false, raid_date: 1 }, now).locked,
      false,
    );
    assert.throws(() => raidOf({ reserves: [] }), /without a raid/);
  });

  it('makes a sheet the way softres.it takes it', async () => {
    let sent: { url: string; body: Record<string, unknown> } | null = null;
    const client = new SoftresClient((async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(init.body as string) as Record<string, unknown> };
      return new Response(JSON.stringify({ id: 'Pdy839gb', admin_token: 'abf35d' }), {
        status: 200,
      });
    }) as unknown as typeof fetch);
    const sheet = await client.create({
      edition: 'forever',
      instanceId: 68,
      faction: 'alliance',
      reserves: 3,
      closesAt: new Date('2026-12-23T18:55:00Z'),
      ownerDiscordId: '1549424151243137145',
      note: 'Relic Hunters',
    });
    assert.deepEqual(sheet, { id: 'Pdy839gb', adminToken: 'abf35d' });
    assert.equal(sent!.url, 'https://softres.it/api/raid');
    assert.deepEqual(
      {
        edition: sent!.body.edition,
        instances: sent!.body.instances,
        reserve_limit: sent!.body.reserve_limit,
        protection: sent!.body.protection,
        discord_id: sent!.body.discord_id,
        raid_date: sent!.body.raid_date,
        auto_lock_at_raid_date: sent!.body.auto_lock_at_raid_date,
      },
      {
        edition: 'forever',
        instances: [68],
        reserve_limit: 3,
        protection: true,
        discord_id: '1549424151243137145',
        raid_date: '2026-12-23T18:55:00.000Z',
        auto_lock_at_raid_date: true,
      },
    );
  });

  it("says softres.it's reason when it refuses", async () => {
    const client = new SoftresClient(
      async () =>
        new Response(JSON.stringify({ message: 'The edition field is required.' }), {
          status: 422,
        }),
    );
    await assert.rejects(
      client.create({
        edition: '',
        instanceId: 68,
        faction: 'alliance',
        reserves: 1,
        closesAt: new Date(),
        ownerDiscordId: '1',
        note: '',
      }),
      /refused the sheet \(422\): The edition field is required\./,
    );
  });

  it('links the sheet, and its manager page', () => {
    assert.equal(softresUrl('Pdy839gb'), 'https://softres.it/raid/Pdy839gb');
    assert.equal(
      softresAdminUrl('Pdy839gb', 'abf35d'),
      'https://softres.it/raid/Pdy839gb?adminToken=abf35d',
    );
  });
});
