-- The Pally Power config an event's setup carries: which blessing each paladin gives each class,
-- and the players that get something else. Set in the backoffice's Setup tab, exported for the
-- Raid Sort addon, which sends it to PallyPower. By sign-up id:
--   { "<entryId>": { "classes": { "WARRIOR": "might" }, "players": { "<entryId>": "salvation" } } }
-- Null for every event that has none, which is all of them until one is set.
BEGIN;

-- AlterTable
ALTER TABLE "signup_events" ADD COLUMN "blessings" JSONB;

COMMIT;
