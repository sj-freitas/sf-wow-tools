import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { BadGatewayException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Session } from '@prisma/client';
import { APP_CONFIG } from '../config/app.config';
import { PrismaService } from '../database/prisma.service';
import type { SessionUser } from './auth.types';
import {
  DiscordApiError,
  DiscordOAuthService,
  type DiscordPartialGuild,
} from './discord-oauth.service';
import { holdsRoleNamed, isGuildAssistant } from './access-rules';
import { TokenCrypto } from './token-crypto';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/**
 * An MCP client's session: this long after it last renewed its token (it does so daily, see
 * `McpOAuthProvider`), so it stays connected while it is used.
 */
export const MCP_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Discord's access token (a week long) is renewed when it has less than this left. */
const DISCORD_RENEW_MARGIN_MS = 24 * 60 * 60 * 1000;

/** The user's own role ids in a server, read at most once per sync (see `syncFromDiscord`). */
type FetchMemberRoles = (discordServerId: string) => Promise<{ roles: string[] }>;

const REAUTH_MESSAGE = 'Your Discord authorization expired. Please log out and log in again.';

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/**
 * What actually went wrong, in one line fit for the log: the error's own name and message, then
 * the chain of causes under it. Both layers matter here: `fetch` reports every network failure as
 * `TypeError: fetch failed` and keeps the real reason (DNS, a reset connection, our timeout) in
 * `cause`, and a Discord failure reaches the log wrapped in the Bad Gateway we answer with.
 */
export function describeError(error: unknown, depth = 3): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const line = `${error.name}: ${error.message}`;
  if (depth === 0 || error.cause === undefined || error.cause === null) {
    return line;
  }
  return `${line} <- ${describeError(error.cause, depth - 1)}`;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly crypto: TokenCrypto;
  /** One Discord sync per user at a time (parallel requests share it). */
  private readonly inFlightSyncs = new Map<string, Promise<void>>();
  /**
   * Users whose last sync failed, and when an ordinary request may try again. Only here: a
   * restart may as well start over, and a session that has been away longer than the wait is
   * going to sync anyway.
   */
  private readonly heldSyncs = new Map<string, { failures: number; retryAt: number }>();
  /** One renewal of a Discord login at a time (its sessions share it). */
  private readonly inFlightRenewals = new Map<string, Promise<string>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly discord: DiscordOAuthService,
    configService: ConfigService,
  ) {
    this.crypto = new TokenCrypto(configService.getOrThrow<string>('SESSION_ENCRYPTION_KEY'));
  }

  /** Completes the OAuth flow: upserts the user, syncs their Discord data, opens a session. */
  async loginWithCode(code: string): Promise<string> {
    const { accessToken, refreshToken, expiresIn } = await this.discord.exchangeCode(code);
    const discordUser = await this.discord.fetchUser(accessToken);

    const user = await this.prisma.user.upsert({
      where: { discordId: discordUser.id },
      create: {
        discordId: discordUser.id,
        username: discordUser.username,
        displayName: discordUser.global_name,
        avatar: discordUser.avatar,
      },
      update: {
        username: discordUser.username,
        displayName: discordUser.global_name,
        avatar: discordUser.avatar,
      },
    });
    try {
      await this.syncFromDiscord(user.id, accessToken);
    } catch (error) {
      // A hiccup at Discord must not lock people out: they keep the access they had, and the
      // next request re-syncs.
      this.logger.warn(`Could not sync Discord data at login: ${describeError(error)}`);
    }

    await this.prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    const token = randomBytes(32).toString('base64url');
    await this.prisma.session.create({
      data: {
        tokenHash: hashToken(token),
        userId: user.id,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        discordAccessToken: this.crypto.encrypt(accessToken),
        discordTokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
        discordRefreshToken: refreshToken ? this.crypto.encrypt(refreshToken) : null,
        discordGrantId: randomUUID(),
      },
    });
    return token;
  }

  /**
   * Re-reads the user's servers and roles from Discord using the token stored
   * with their session, unless it was synced recently (and `force` is false).
   * Throws Unauthorized if the stored Discord token is missing or rejected.
   */
  async refresh(sessionToken: string, { force }: { force: boolean }): Promise<void> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(sessionToken) },
    });
    if (!session || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Not logged in');
    }
    const maxAge = force
      ? APP_CONFIG.discordForceSyncMinIntervalMs
      : APP_CONFIG.discordSyncMaxAgeMs;
    if (Date.now() - session.discordSyncedAt.getTime() < maxAge) {
      return;
    }
    const accessToken = await this.discordTokenOf(session);
    if (!accessToken) {
      await this.endSession(session.id);
      throw new UnauthorizedException(REAUTH_MESSAGE);
    }

    const held = this.heldSyncs.get(session.userId);
    if (!force && held && Date.now() < held.retryAt) {
      // The last sync failed and we are waiting it out. The user keeps the servers and roles they
      // had; a refresh they ask for themselves still goes through.
      return;
    }

    let sync = this.inFlightSyncs.get(session.userId);
    if (!sync) {
      sync = this.syncFromDiscord(session.userId, accessToken).finally(() =>
        this.inFlightSyncs.delete(session.userId),
      );
      this.inFlightSyncs.set(session.userId, sync);
    }
    try {
      await sync;
    } catch (error) {
      if (error instanceof DiscordApiError && error.discordStatus === 401) {
        // Discord no longer accepts the token: end the session so the user logs in again.
        await this.endSession(session.id);
        throw new UnauthorizedException(REAUTH_MESSAGE);
      }
      const { failures, waitMs } = this.holdSync(session.userId);
      this.logger.warn(
        `Discord sync failed (${failures} in a row, next automatic try in ` +
          `${Math.round(waitMs / 1000)}s): ` +
          describeError(error),
      );
      // The cause goes with it for anyone who catches this; the user only sees the message.
      // `description` keeps the response body as it was.
      throw new BadGatewayException('Could not reach Discord. Try again in a moment.', {
        cause: error,
        description: 'Bad Gateway',
      });
    }
    this.heldSyncs.delete(session.userId);
    await this.prisma.session.update({
      where: { id: session.id },
      data: { discordSyncedAt: new Date() },
    });
  }

  /**
   * Refresh for ordinary requests. If the session can no longer be used (Discord
   * token expired or revoked) this throws Unauthorized so the caller must log in
   * again; other failures only delay the next attempt.
   */
  async refreshIfStale(sessionToken: string): Promise<void> {
    try {
      await this.refresh(sessionToken, { force: false });
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      if (!(error instanceof BadGatewayException)) {
        // A sync failure was already logged with its cause by `refresh`; this is one of ours.
        this.logger.warn(`Discord re-sync failed: ${describeError(error)}`);
      }
      await this.prisma.session.updateMany({
        where: { tokenHash: hashToken(sessionToken) },
        data: { discordSyncedAt: new Date() },
      });
    }
  }

  /**
   * The session's Discord access token, renewed first when it has less than a day left and the
   * session has Discord's refresh token. Null when there is none to use any more: the session
   * ends. Throws Bad Gateway when it has expired and Discord can't be reached to renew it.
   */
  private async discordTokenOf(session: Session): Promise<string | null> {
    if (!session.discordAccessToken) return null;
    const current = this.crypto.decrypt(session.discordAccessToken);
    const expiresAt = session.discordTokenExpiresAt?.getTime() ?? Infinity;
    if (expiresAt - Date.now() > DISCORD_RENEW_MARGIN_MS) return current;
    const expired = expiresAt <= Date.now();
    if (!session.discordRefreshToken) return expired ? null : current;
    try {
      return await this.renewDiscordToken(session, session.discordRefreshToken);
    } catch (error) {
      if (error instanceof DiscordApiError && [400, 401].includes(error.discordStatus)) {
        // Another session of the same login may have renewed it first (the refresh token we
        // read is then spent): use what it stored.
        const now = await this.prisma.session.findUnique({ where: { id: session.id } });
        const renewedAt = now?.discordTokenExpiresAt?.getTime() ?? 0;
        if (now?.discordAccessToken && renewedAt > expiresAt) {
          return this.crypto.decrypt(now.discordAccessToken);
        }
        // Refused for good: the session lasts as long as its token, without asking again.
        this.logger.warn(`Could not renew a Discord login: ${describeError(error)}`);
        await this.prisma.session.updateMany({
          where: { id: session.id },
          data: { discordRefreshToken: null },
        });
        return expired ? null : current;
      }
      if (!expired) return current;
      throw new BadGatewayException('Could not reach Discord. Try again in a moment.', {
        cause: error,
        description: 'Bad Gateway',
      });
    }
  }

  /** Renews a Discord login for every session made from it; returns the new access token. */
  private renewDiscordToken(session: Session, refreshToken: string): Promise<string> {
    const key = session.discordGrantId ?? session.id;
    let renewal = this.inFlightRenewals.get(key);
    if (!renewal) {
      renewal = (async () => {
        const renewed = await this.discord.renewToken(this.crypto.decrypt(refreshToken));
        await this.prisma.session.updateMany({
          where: session.discordGrantId
            ? { discordGrantId: session.discordGrantId }
            : { id: session.id },
          data: {
            discordAccessToken: this.crypto.encrypt(renewed.accessToken),
            discordTokenExpiresAt: new Date(Date.now() + renewed.expiresIn * 1000),
            discordRefreshToken: renewed.refreshToken
              ? this.crypto.encrypt(renewed.refreshToken)
              : null,
          },
        });
        return renewed.accessToken;
      })().finally(() => this.inFlightRenewals.delete(key));
      this.inFlightRenewals.set(key, renewal);
    }
    return renewal;
  }

  private async endSession(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  /** Records a failed sync and says how long ordinary requests now leave Discord alone. */
  private holdSync(userId: string): { failures: number; waitMs: number } {
    const failures = (this.heldSyncs.get(userId)?.failures ?? 0) + 1;
    const waitMs = Math.min(
      APP_CONFIG.discordSyncRetryBaseMs * 2 ** (failures - 1),
      APP_CONFIG.discordSyncRetryMaxMs,
    );
    this.heldSyncs.set(userId, { failures, retryAt: Date.now() + waitMs });
    return { failures, waitMs };
  }

  private async syncFromDiscord(userId: string, accessToken: string): Promise<void> {
    // The user's member record in a server is wanted twice over a sync: for the admin role, and
    // again for the officer role in the guild's main server. Discord allows about one request a
    // second on that route, so asking twice within the same sync earned a 429 that failed the
    // whole thing. Ask once per server and share the answer.
    const pendingMembers = new Map<string, Promise<{ roles: string[] }>>();
    const fetchMemberRoles: FetchMemberRoles = (discordServerId) => {
      let pending = pendingMembers.get(discordServerId);
      if (!pending) {
        pending = this.discord.fetchGuildMember(accessToken, discordServerId);
        pendingMembers.set(discordServerId, pending);
      }
      return pending;
    };

    const discordGuilds = await this.discord.fetchGuilds(accessToken);
    const adminServers = await this.findAdminServers(fetchMemberRoles, discordGuilds);
    const adminServerIds = new Set(adminServers.map((server) => server.id));
    const userServerIds = discordGuilds.map((guild) => guild.id);

    const guilds = await this.prisma.guild.findMany({
      where: { servers: { some: { discordId: { in: userServerIds } } } },
      select: {
        id: true,
        officerRoleId: true,
        servers: { select: { discordId: true, isMain: true } },
      },
    });
    const adminGuildIds = new Set(
      guilds
        .filter((guild) =>
          isGuildAssistant(
            guild.servers.map((server) => server.discordId),
            adminServerIds,
          ),
        )
        .map((guild) => guild.id),
    );

    const officerGuildIds = await this.findOfficerGuildIds(
      fetchMemberRoles,
      guilds,
      new Set(userServerIds),
    );

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { discordId: true, username: true },
    });

    await this.prisma.$transaction([
      // Keep the user's own player rows labelled with their current Discord username.
      this.prisma.player.updateMany({
        where: { discordUserId: user.discordId },
        data: { discordUsername: user.username },
      }),
      this.prisma.guildAccess.deleteMany({ where: { userId } }),
      this.prisma.guildAccess.createMany({
        data: guilds.map((guild) => ({
          userId,
          guildId: guild.id,
          isAdmin: adminGuildIds.has(guild.id),
          isOfficer: officerGuildIds.has(guild.id),
        })),
      }),
      this.prisma.userAdminServer.deleteMany({ where: { userId } }),
      this.prisma.userAdminServer.createMany({
        data: adminServers.map((server) => ({
          userId,
          discordId: server.id,
          name: server.name,
          icon: server.icon ?? null,
        })),
      }),
      ...discordGuilds.map((guild) =>
        this.prisma.discordServer.updateMany({
          where: { discordId: guild.id },
          data: { name: guild.name, icon: guild.icon ?? null },
        }),
      ),
    ]);
  }

  /**
   * Servers (among the user's) where the bot is present and the user holds the
   * admin role. The bot must be present to read the server's role list.
   */
  private async findAdminServers(
    fetchMemberRoles: FetchMemberRoles,
    userServers: DiscordPartialGuild[],
  ): Promise<DiscordPartialGuild[]> {
    // A failure here throws: better to keep the roles we already know than to wipe them all.
    const botServerIds = await this.discord.fetchBotGuildIds();
    const results = await Promise.all(
      userServers
        .filter((server) => botServerIds.has(server.id))
        .map(async (server) =>
          (await this.hasAdminRole(fetchMemberRoles, server.id)) ? server : null,
        ),
    );
    return results.filter((server): server is DiscordPartialGuild => server !== null);
  }

  /** Guilds where the user holds the guild's officer role in its main server. */
  private async findOfficerGuildIds(
    fetchMemberRoles: FetchMemberRoles,
    guilds: {
      id: string;
      officerRoleId: string | null;
      servers: { discordId: string; isMain: boolean }[];
    }[],
    userServerIds: Set<string>,
  ): Promise<Set<string>> {
    const results = await Promise.all(
      guilds.map(async (guild) => {
        const main = guild.servers.find((server) => server.isMain);
        if (!guild.officerRoleId || !main || !userServerIds.has(main.discordId)) {
          return null;
        }
        try {
          const member = await fetchMemberRoles(main.discordId);
          return member.roles.includes(guild.officerRoleId) ? guild.id : null;
        } catch (error) {
          if (isNotAMember(error)) return null;
          throw error;
        }
      }),
    );
    return new Set(results.filter((guildId): guildId is string => guildId !== null));
  }

  private async hasAdminRole(
    fetchMemberRoles: FetchMemberRoles,
    discordServerId: string,
  ): Promise<boolean> {
    try {
      const [member, roles] = await Promise.all([
        fetchMemberRoles(discordServerId),
        this.discord.fetchGuildRoles(discordServerId),
      ]);
      return holdsRoleNamed(roles, member.roles, APP_CONFIG.adminRoleName);
    } catch (error) {
      if (isNotAMember(error)) return false;
      throw error;
    }
  }

  async findUserBySessionToken(token: string): Promise<SessionUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!session || session.expiresAt < new Date()) {
      return null;
    }
    const { id, discordId, username, displayName, avatar } = session.user;
    return { id, discordId, username, displayName: displayName ?? username, avatar };
  }

  /**
   * Whether the session's Discord login can be renewed (it has Discord's refresh token). One
   * that can't ends with its Discord token, so an MCP client connected from it would too.
   */
  async isRenewable(sessionToken: string): Promise<boolean> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(sessionToken) },
      select: { discordRefreshToken: true },
    });
    return Boolean(session?.discordRefreshToken);
  }

  /**
   * A second session for the user of `sessionToken`, sharing its Discord login: what an MCP
   * client gets when the user connects it. It lasts `MCP_SESSION_TTL_MS`, and `extendLinkedSession`
   * renews that; a login that can't be renewed caps it at its Discord token's end.
   */
  async createLinkedSession(sessionToken: string): Promise<{ token: string; expiresAt: Date }> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(sessionToken) },
    });
    if (!session || session.expiresAt < new Date() || !session.discordAccessToken) {
      throw new UnauthorizedException('Not logged in');
    }
    const expiresAt = linkedSessionEnd(session);
    const token = randomBytes(32).toString('base64url');
    await this.prisma.session.create({
      data: {
        tokenHash: hashToken(token),
        userId: session.userId,
        expiresAt,
        discordAccessToken: session.discordAccessToken,
        discordTokenExpiresAt: session.discordTokenExpiresAt,
        discordRefreshToken: session.discordRefreshToken,
        discordGrantId: session.discordGrantId,
        discordSyncedAt: session.discordSyncedAt,
      },
    });
    return { token, expiresAt };
  }

  /**
   * An MCP client renewing its token: its session lasts `MCP_SESSION_TTL_MS` from now (capped as
   * in `createLinkedSession`), once Discord still accepts its login (renewing that if due).
   * Throws Unauthorized when the session is gone or its login is dead: connect again.
   */
  async extendLinkedSession(token: string): Promise<Date> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!session || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Not logged in');
    }
    await this.refreshIfStale(token);
    const now = await this.prisma.session.findUnique({ where: { id: session.id } });
    if (!now) throw new UnauthorizedException(REAUTH_MESSAGE);
    const expiresAt = linkedSessionEnd(now);
    await this.prisma.session.update({ where: { id: session.id }, data: { expiresAt } });
    return expiresAt;
  }

  async logout(token: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }
}

/** When an MCP session made from (or renewing) this Discord login ends. */
function linkedSessionEnd(session: Session): Date {
  const end = Date.now() + MCP_SESSION_TTL_MS;
  if (session.discordRefreshToken || !session.discordTokenExpiresAt) return new Date(end);
  return new Date(Math.min(end, session.discordTokenExpiresAt.getTime()));
}

/** Discord says the user is not in that server (or may not be looked up there): they hold no role. */
function isNotAMember(error: unknown): boolean {
  return (
    error instanceof DiscordApiError && (error.discordStatus === 404 || error.discordStatus === 403)
  );
}
