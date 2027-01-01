-- "Add Loot URL": a raid can link loot someone set up themselves (a softres.it sheet) instead of
-- using one of the guild's Loot Systems, with the link's text. None for every event so far.
BEGIN;

-- AlterTable
ALTER TABLE "signup_events" ADD COLUMN "loot_url" TEXT,
ADD COLUMN "loot_url_text" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "signup_raids" ADD COLUMN "loot_url" TEXT,
ADD COLUMN "loot_url_text" TEXT NOT NULL DEFAULT '';

COMMIT;
