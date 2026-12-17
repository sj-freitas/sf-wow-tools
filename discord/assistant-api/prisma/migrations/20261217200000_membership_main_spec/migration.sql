-- The spec a character mainly plays in one guild, one of its roles; null until someone says.
-- It is per membership, not per character: the same character can be one guild's tank and
-- another's healer. Every membership so far starts without one.
-- AlterTable
ALTER TABLE "character_guild_memberships" ADD COLUMN "main_spec" "Role";
