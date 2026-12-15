-- Whether an event's raid setup post also lists the bench: who signed up and isn't in a group.
-- Off for every event (it's an option when posting); the bench is never mentioned.
BEGIN;

-- AlterTable
ALTER TABLE "signup_events" ADD COLUMN "setup_shows_bench" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
