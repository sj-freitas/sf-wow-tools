/**
 * Who is asking for an audit, and how much of one they may be shown.
 *
 * The audits are reports about people, so until now they were Officers only. A raider's own
 * results are their own business too: a member of the guild sees the rows that are their
 * characters' and nothing else — not the other raiders, not the raid's figures, not the notes.
 * Which characters are theirs is the same rule the rest of the site uses for "mine": the character
 * is claimed by their player (`Character.playerId` -> `Player.discordUserId`) and is on this
 * guild's roster.
 */

import { ForbiddenException } from '@nestjs/common';
import { canManageAllCharacters } from '../auth/access-rules';
import type { GuildAccessService } from '../auth/guild-access.service';
import type { PrismaService } from '../database/prisma.service';

/** The user an audit is being read for: their login and the Discord account characters hang off. */
export interface AuditUser {
  id: string;
  discordId: string;
}

/**
 * An Officer sees every raider. Anyone else in the guild sees only the rows whose character is one
 * of `characterIds` — empty when they have no character on this roster, which shows them nothing.
 */
export type AuditViewer = { officer: true } | { officer: false; characterIds: ReadonlySet<string> };

/** The services the lookup needs; both audit services already hold them. */
export interface AuditViewerDeps {
  guildAccess: Pick<GuildAccessService, 'find'>;
  prisma: Pick<PrismaService, 'character'>;
}

/**
 * How much of this guild's audits the user may see. Throws for anyone who is not in the guild at
 * all: `what` finishes "Only members of this guild can ...".
 */
export async function auditViewerOf(
  deps: AuditViewerDeps,
  user: AuditUser,
  guildId: string,
  what: string,
): Promise<AuditViewer> {
  const access = await deps.guildAccess.find(user.id, guildId);
  if (!access) throw new ForbiddenException(`Only members of this guild can ${what}`);
  if (canManageAllCharacters(access)) return { officer: true };
  const own = await deps.prisma.character.findMany({
    where: { player: { discordUserId: user.discordId }, guilds: { some: { guildId } } },
    select: { id: true },
  });
  return { officer: false, characterIds: new Set(own.map((character) => character.id)) };
}

/** The same, but only an Officer passes: uploading a log, deleting a night, posting a report. */
export async function mustBeOfficer(
  deps: Pick<AuditViewerDeps, 'guildAccess'>,
  userId: string,
  guildId: string,
  what: string,
): Promise<void> {
  const access = await deps.guildAccess.find(userId, guildId);
  if (!access || !canManageAllCharacters(access)) {
    throw new ForbiddenException(`Only Officers can ${what}`);
  }
}

/** Whether a row about this character is the viewer's own to see. */
export const viewerOwns = (viewer: AuditViewer, characterId: string | null): boolean =>
  viewer.officer || (characterId !== null && viewer.characterIds.has(characterId));
