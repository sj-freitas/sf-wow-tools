import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const DISCORD_API = 'https://discord.com/api/v10';
const MAX_MEMBER_PAGES = 10;
/**
 * How long one Discord call may take. Without it a stuck call holds up whatever asked for it for as
 * long as Discord leaves the connection open — an upload waiting on a membership check, say, which
 * its uploader gives up on long before.
 */
const TIMEOUT_MS = 10_000;
/**
 * The longest we will wait out a rate limit before giving up on the call. Discord asks for a second
 * or so on these routes; anything longer belongs to the caller's own backoff, not to a held request.
 */
const MAX_RETRY_AFTER_MS = 5_000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A failed Discord API call. Status 401 means the access token was rejected. */
export class DiscordApiError extends UnauthorizedException {
  constructor(
    readonly discordStatus: number,
    message: string,
    /** How long Discord asked us to wait (its `Retry-After`), when it said so. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

export interface DiscordUser {
  id: string;
  username: string;
  /** The display name shown in Discord; null when the account has none. */
  global_name: string | null;
  avatar: string | null;
}

export interface DiscordPartialGuild {
  id: string;
  name: string;
  /** Icon hash; null when the server has no icon. */
  icon?: string | null;
}

export interface DiscordProfile {
  id: string;
  username: string;
  global_name: string | null;
  bot?: boolean;
}

export interface DiscordServerMember {
  nick: string | null;
  /** Ids of the roles the member holds in the server. */
  roles: string[];
  user: DiscordProfile;
}

export interface DiscordRole {
  id: string;
  name: string;
}

/** What Discord answers a login code or a renewal with. */
export interface DiscordTokens {
  accessToken: string;
  /** Renews the access token (`renewToken`); Discord gives a new one each time. */
  refreshToken: string | null;
  /** Seconds the access token lasts (a week). */
  expiresIn: number;
}

@Injectable()
export class DiscordOAuthService {
  private readonly logger = new Logger(DiscordOAuthService.name);
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly botToken: string;
  readonly redirectUri: string;

  constructor(configService: ConfigService) {
    this.clientId = configService.getOrThrow<string>('DISCORD_APPLICATION_ID');
    this.clientSecret = configService.getOrThrow<string>('DISCORD_CLIENT_SECRET');
    this.botToken = configService.getOrThrow<string>('DISCORD_TOKEN');
    this.redirectUri = configService.getOrThrow<string>('DISCORD_OAUTH_REDIRECT_URI');
  }

  /** `prompt: 'none'` skips Discord's consent screen for already-authorized users. */
  buildAuthorizeUrl(state: string, prompt: 'none' | 'consent'): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: 'identify guilds guilds.members.read',
      state,
      prompt,
    });
    return `https://discord.com/oauth2/authorize?${params.toString()}`;
  }

  async exchangeCode(code: string): Promise<DiscordTokens> {
    const response = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.redirectUri,
      }),
    });
    if (!response.ok) {
      // Discord says why (`invalid_grant`: the code was already used or has expired; a wrong
      // redirect_uri or client secret otherwise). Its error fields hold no secrets.
      const reason = (await response.json().catch(() => ({}))) as {
        error?: string;
        error_description?: string;
      };
      this.logger.warn(
        `Discord rejected a login code (${response.status}): ${reason.error ?? 'unknown'}` +
          (reason.error_description ? ` - ${reason.error_description}` : ''),
      );
      throw new UnauthorizedException('Discord rejected the login code');
    }
    return tokensOf(await response.json());
  }

  /**
   * A new access token (and refresh token) for the user, from the refresh token Discord gave with
   * the last one. A DiscordApiError with status 400 or 401 means Discord refused it for good (the
   * user removed the app, or the refresh token was already used); anything else is temporary.
   */
  async renewToken(refreshToken: string): Promise<DiscordTokens> {
    const response = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const reason = (await response.json().catch(() => ({}))) as { error?: string };
      throw new DiscordApiError(
        response.status,
        `Discord refused to renew a login (${response.status}): ${reason.error ?? 'unknown'}`,
      );
    }
    return tokensOf(await response.json());
  }

  fetchUser(accessToken: string): Promise<DiscordUser> {
    return this.get<DiscordUser>('/users/@me', `Bearer ${accessToken}`);
  }

  fetchGuilds(accessToken: string): Promise<DiscordPartialGuild[]> {
    return this.get<DiscordPartialGuild[]>('/users/@me/guilds', `Bearer ${accessToken}`);
  }

  /** Ids of every server the bot is in (paginated, 200 per page). */
  async fetchBotGuildIds(): Promise<Set<string>> {
    const ids = new Set<string>();
    let after: string | undefined;
    for (;;) {
      const query = new URLSearchParams({ limit: '200', ...(after && { after }) });
      const page = await this.get<DiscordPartialGuild[]>(
        `/users/@me/guilds?${query.toString()}`,
        `Bot ${this.botToken}`,
      );
      page.forEach((guild) => ids.add(guild.id));
      if (page.length < 200) {
        return ids;
      }
      after = page[page.length - 1].id;
    }
  }

  /** Any user's public profile by id, read with the bot token (no intent needed). */
  fetchUserById(userId: string): Promise<DiscordProfile> {
    return this.get<DiscordProfile>(`/users/${userId}`, `Bot ${this.botToken}`);
  }

  /**
   * A user's member record in a server, read with the bot token. Fails (404)
   * when the user isn't in the server; needs the bot to be in the server.
   */
  fetchServerMember(serverId: string, userId: string): Promise<DiscordServerMember> {
    return this.get<DiscordServerMember>(
      `/guilds/${serverId}/members/${userId}`,
      `Bot ${this.botToken}`,
    );
  }

  /**
   * Every human member of a server, read with the bot token in pages of 1000
   * (capped at MAX_MEMBER_PAGES pages). Discord only allows this when the
   * Server Members privileged intent is enabled for the application.
   */
  async fetchServerMembers(serverId: string): Promise<DiscordServerMember[]> {
    const members: DiscordServerMember[] = [];
    let after = '0';
    for (let page = 0; page < MAX_MEMBER_PAGES; page++) {
      const batch = await this.get<DiscordServerMember[]>(
        `/guilds/${serverId}/members?limit=1000&after=${after}`,
        `Bot ${this.botToken}`,
      );
      members.push(...batch.filter((member) => !member.user.bot));
      if (batch.length < 1000) {
        break;
      }
      after = batch[batch.length - 1].user.id;
    }
    return members;
  }

  /** The user's own member record (role ids) in a server. Needs `guilds.members.read`. */
  fetchGuildMember(accessToken: string, guildId: string): Promise<{ roles: string[] }> {
    return this.get<{ roles: string[] }>(
      `/users/@me/guilds/${guildId}/member`,
      `Bearer ${accessToken}`,
    );
  }

  /** All roles of a server, read with the bot token (the bot must be in the server). */
  fetchGuildRoles(guildId: string): Promise<DiscordRole[]> {
    return this.get<DiscordRole[]>(`/guilds/${guildId}/roles`, `Bot ${this.botToken}`);
  }

  private async get<T>(path: string, authorization: string, mayRetry = true): Promise<T> {
    const response = await fetch(`${DISCORD_API}${path}`, {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      // Name the route and the status: every caller wraps this, so the message is all the log has
      // to go on. On a 429 Discord also says how long to wait, which decides what we do next.
      const retryAfterMs = readRetryAfterMs(response.headers.get('retry-after'));
      if (response.status === 429 && mayRetry) {
        // Doing what Discord asked. Some of these routes allow a single request a second, which
        // two calls of one sync can reach between them; waiting it out costs a second, while
        // throwing costs the caller everything it was doing.
        const waitMs = Math.min(retryAfterMs ?? 1_000, MAX_RETRY_AFTER_MS);
        this.logger.warn(`Discord rate-limited ${path}; waiting ${waitMs}ms and asking again`);
        await sleep(waitMs);
        return this.get<T>(path, authorization, false);
      }
      throw new DiscordApiError(
        response.status,
        `Discord request ${path} failed (${response.status})` +
          (retryAfterMs === undefined ? '' : `, retry after ${retryAfterMs}ms`),
        retryAfterMs,
      );
    }
    return (await response.json()) as T;
  }
}

/** Discord's `Retry-After` in milliseconds; it sends seconds, fractional on a 429. */
function readRetryAfterMs(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : undefined;
}

function tokensOf(body: unknown): DiscordTokens {
  const tokens = body as { access_token: string; refresh_token?: string; expires_in: number };
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    expiresIn: tokens.expires_in,
  };
}
