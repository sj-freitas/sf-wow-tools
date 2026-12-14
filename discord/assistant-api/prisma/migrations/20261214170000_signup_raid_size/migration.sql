-- How many people an event is for: 5, 10, 20 or 40. The raid setup keeps its 8 groups; the
-- setup's Autosort fills them up to this size, with the tanks, healers and DPS it wants. Every
-- event made before has 40, the most the groups hold, which is how Autosort treated them.
BEGIN;

-- AlterTable
ALTER TABLE "signup_events" ADD COLUMN "raid_size" INTEGER NOT NULL DEFAULT 40;

COMMIT;
