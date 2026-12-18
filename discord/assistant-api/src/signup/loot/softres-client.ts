/**
 * softres.it, the soft-reserve site, as the loot system uses it. It has no documented API; what
 * is here was checked against the live site on 2026-12-18 (its rewrite of July 2026):
 *
 * - **Create**: `POST https://softres.it/api/raid` with JSON (no login, no CSRF). With
 *   `protection` on (raiders log in to reserve, so a reserve carries their Discord id) it wants a
 *   `discord_id`, the sheet's owner: we give the bot's. The answer is the raid, with `id` (the
 *   sheet is `https://softres.it/raid/<id>`) and `admin_token`, which manages it. `raid_date` with
 *   `auto_lock_at_raid_date` makes softres.it lock the sheet on its own at that time.
 * - **Read**: `GET https://softres.it/api/raid/<id>`, public: `reserves[]`, each with the typed
 *   character `name` and, for someone logged in with Discord, `discord_id` (or `user.discord_id`).
 * - **Change** (the raid date): only the web form does it, `PUT https://softres.it/raid/<id>` as a
 *   manager: a session that opened `/raid/<id>?adminToken=<token>`, with Laravel's XSRF cookie
 *   sent back as a header. Used only when a sheet's closing time moves.
 *
 * The site may change under us; every call has a timeout and failures are thrown with a reason
 * that the worker logs and retries.
 */

const SITE = 'https://softres.it';
const TIMEOUT_MS = 30_000;
const USER_AGENT = 'GuildAssistant (+https://guildassistant.app)';

/** What a sheet is made with. */
export interface SoftresSheetInput {
  /** softres.it's edition: "forever", "classic", … (`softresRaidOf`). */
  edition: string;
  /** softres.it's numeric instance id of the raid. */
  instanceId: number;
  faction: 'alliance' | 'horde';
  /** Soft-reserves per character. */
  reserves: number;
  /** When it locks (softres.it's raid date, with auto-lock). */
  closesAt: Date;
  /** The Discord account that owns it on softres.it (the bot's). */
  ownerDiscordId: string;
  /** Shown on the sheet. */
  note: string;
}

export interface SoftresSheet {
  id: string;
  adminToken: string;
}

/** One soft-reserve on a sheet: the character name typed, and the Discord account if logged in. */
export interface SoftresReserve {
  name: string;
  discordId: string | null;
}

export interface SoftresRaid {
  id: string;
  /** Locked by hand, or by its date having passed (auto-lock). */
  locked: boolean;
  reserves: SoftresReserve[];
}

type Fetch = typeof fetch;

/** The sheet's page on softres.it, for raiders. */
export const softresUrl = (id: string): string => `${SITE}/raid/${encodeURIComponent(id)}`;

/** The sheet's page with its token, which makes whoever opens it a manager (Officers only). */
export const softresAdminUrl = (id: string, token: string): string =>
  `${softresUrl(id)}?adminToken=${encodeURIComponent(token)}`;

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : typeof value === 'number'
      ? String(value)
      : null;

/** A reserve of `GET /api/raid/<id>`, whichever of its known shapes it comes in. */
export function reserveOf(value: unknown): SoftresReserve | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const user =
    raw.user && typeof raw.user === 'object' ? (raw.user as Record<string, unknown>) : {};
  const name = text(raw.name);
  const discordId = text(raw.discord_id) ?? text(user.discord_id);
  if (!name && !discordId) return null;
  return { name: name ?? '', discordId };
}

/** `GET /api/raid/<id>`'s answer, read. */
export function raidOf(value: unknown, now: Date = new Date()): SoftresRaid {
  const raw = (value ?? {}) as Record<string, unknown>;
  const id = text(raw.id);
  if (!id) throw new Error('softres.it answered without a raid');
  // raid_date is in seconds; auto-lock locks it once that has passed.
  const date = typeof raw.raid_date === 'number' ? raw.raid_date * 1000 : null;
  const lockedByDate =
    raw.auto_lock_at_raid_date === true && date !== null && date <= now.getTime();
  return {
    id,
    locked: raw.locked === true || lockedByDate,
    reserves: (Array.isArray(raw.reserves) ? raw.reserves : [])
      .map(reserveOf)
      .filter((reserve): reserve is SoftresReserve => reserve !== null),
  };
}

export class SoftresClient {
  constructor(private readonly fetcher: Fetch = fetch) {}

  /** Makes a sheet; throws with softres.it's reason if it refuses. */
  async create(input: SoftresSheetInput): Promise<SoftresSheet> {
    const response = await this.request(`${SITE}/api/raid`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        edition: input.edition,
        instances: [input.instanceId],
        faction: input.faction,
        // Raiders log in (with Discord, mostly) to reserve, so we know who reserved.
        protection: true,
        discord_id: input.ownerDiscordId,
        reserve_limit: input.reserves,
        item_limit: 0,
        item_reserve_limit: 0,
        hide_reserves: false,
        notes_enabled: true,
        class_restrictions: true,
        note: input.note,
        raid_date: input.closesAt.toISOString(),
        auto_lock_at_raid_date: true,
      }),
    });
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const reason = body && typeof body.message === 'string' ? body.message : '';
      throw new Error(
        `softres.it refused the sheet (${response.status})${reason && `: ${reason}`}`,
      );
    }
    const id = text(body?.id);
    const adminToken = text(body?.admin_token);
    if (!id || !adminToken) throw new Error('softres.it made the sheet but gave no id or token');
    return { id, adminToken };
  }

  /** The sheet as it is now: locked or not, and its reserves. */
  async get(id: string, now: Date = new Date()): Promise<SoftresRaid> {
    const response = await this.request(`${SITE}/api/raid/${encodeURIComponent(id)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`softres.it could not read sheet ${id} (${response.status})`);
    return raidOf(await response.json(), now);
  }

  /** Moves the sheet's raid date (when it locks itself), as its manager on the web form. */
  async setCloseTime(id: string, adminToken: string, closesAt: Date): Promise<void> {
    const cookies = new Map<string, string>();
    const keep = (response: Response) => {
      for (const header of response.headers.getSetCookie?.() ?? []) {
        const [pair] = header.split(';');
        const at = pair.indexOf('=');
        if (at > 0) cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
      }
    };
    const cookieHeader = () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    // Opening the page with the token makes this session the sheet's manager (it redirects).
    let url = softresAdminUrl(id, adminToken);
    for (let hop = 0; hop < 5; hop++) {
      const page = await this.request(url, {
        headers: { Accept: 'text/html', Cookie: cookieHeader() },
        redirect: 'manual',
      });
      keep(page);
      const next = page.headers.get('location');
      if (page.status < 300 || page.status >= 400 || !next) break;
      url = new URL(next, SITE).toString();
    }
    const xsrf = cookies.get('XSRF-TOKEN');
    if (!xsrf) throw new Error('softres.it gave no session to change the sheet');
    const response = await this.request(softresUrl(id), {
      method: 'PUT',
      headers: {
        Accept: 'text/html, application/xhtml+xml',
        'Content-Type': 'application/json',
        Cookie: cookieHeader(),
        'X-XSRF-TOKEN': decodeURIComponent(xsrf),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ raid_date: closesAt.toISOString(), auto_lock_at_raid_date: true }),
      redirect: 'manual',
    });
    // The form answers with a redirect back to the sheet when it took the change.
    if (response.status >= 400) {
      throw new Error(`softres.it refused to change sheet ${id} (${response.status})`);
    }
    const sheet = await this.request(`${SITE}/api/raid/${encodeURIComponent(id)}`, {
      headers: { Accept: 'application/json' },
    });
    const date = ((await sheet.json().catch(() => ({}))) as { raid_date?: unknown }).raid_date;
    if (typeof date !== 'number' || Math.abs(date * 1000 - closesAt.getTime()) > 60_000) {
      throw new Error(`softres.it did not take sheet ${id}'s new closing time`);
    }
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    return this.fetcher(url, {
      ...init,
      headers: { 'User-Agent': USER_AGENT, ...(init.headers as Record<string, string>) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }
}
