import { formatCharacterName } from '../characters/character-name';
import { characterArmoryLink } from '../game/games';
import { characterRolesInGuild, type EntryRow } from './signup-events.service';

/**
 * One sign-up as the backoffice gets it. `guildId` is the event's guild, whose roles for the
 * character are the ones the raid setup offers. `note` only for organisers and the person
 * themselves. `criteriaReason`: why its character doesn't meet the event's sign-up criteria as they
 * are now (signup-criteria.ts), which the website shows as a warning; null when it does, or when
 * the event has no criteria.
 */
export const toEntryDto = (
  entry: EntryRow,
  guildId: string,
  withNote: boolean,
  criteriaReason: string | null = null,
) => ({
  id: entry.id,
  discordUserId: entry.discordUserId,
  discordName: entry.discordName,
  characterId: entry.characterId,
  characterName: entry.character ? formatCharacterName(entry.character) : null,
  // The character page's name segment (`Name-Lastname`, or `Name`), as the backoffice links it.
  characterPath: entry.character
    ? [entry.character.firstName, entry.character.lastName].filter(Boolean).join('-')
    : null,
  characterClass: entry.character?.class ?? null,
  characterLevel: entry.character?.level ?? null,
  // The roles its character plays in this guild, which organisers can switch it to in the raid
  // setup; empty when they aren't known (then any role goes, as when signing up).
  characterRoles: characterRolesInGuild(entry.character, guildId),
  // Its page in Blizzard's armory ("Check armory" in the raid setup); null without a character,
  // or when its version has no armory.
  armoryLink: entry.character ? characterArmoryLink(entry.character) : null,
  role: entry.role,
  status: entry.status,
  note: withNote ? entry.note : null,
  groupNumber: entry.groupNumber,
  groupSlot: entry.groupSlot,
  // Whose groups those are in a split event (teams.ts); 1 otherwise, and on the bench.
  team: entry.team,
  assist: entry.assist,
  criteriaReason,
  /** When they first answered: the order of the sign-up numbers. */
  createdAt: entry.createdAt.toISOString(),
  updatedAt: entry.updatedAt.toISOString(),
});
