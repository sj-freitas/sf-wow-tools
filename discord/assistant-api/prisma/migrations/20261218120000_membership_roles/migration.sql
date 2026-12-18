-- The roles a character plays in ONE guild, so the same character can be one guild's tank and
-- another's healer. Empty (the default, and what every membership so far keeps) means "whatever
-- the character itself plays": `characters.roles`, which readers fall back to, so nothing is
-- backfilled here. A guild's edit writes both this and the character's own roles.
-- AlterTable
ALTER TABLE "character_guild_memberships" ADD COLUMN "roles" "Role"[] DEFAULT ARRAY[]::"Role"[];
