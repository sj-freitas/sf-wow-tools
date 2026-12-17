-- A hidden attribute ("PuG"): the roster leaves its characters out until it is picked in the
-- roster's filter. Every attribute so far shows as before.
-- AlterTable
ALTER TABLE "guild_attributes" ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;
