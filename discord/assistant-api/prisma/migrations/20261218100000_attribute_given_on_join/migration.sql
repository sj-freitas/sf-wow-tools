-- The labels a guild gives by itself to a character that is added from Discord (someone signing up
-- with a character Guild Assistant did not know yet), such as "PuG". Off for every label there is:
-- a guild says which ones it wants on the roster's Manage labels panel.
-- AlterTable
ALTER TABLE "guild_attributes" ADD COLUMN "given_on_join" BOOLEAN NOT NULL DEFAULT false;
