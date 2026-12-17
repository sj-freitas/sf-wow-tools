-- Splitting an event into teams (two raids from the same sign-ups, sharing the bench), and a
-- setup with as many groups as its raid size takes (2 for 10, 4 for 20, 8 for 40) instead of
-- always 8. Every event so far is one team: team 1, the event's own setup fields.
BEGIN;

-- AlterTable
ALTER TABLE "signup_entries" ADD COLUMN "team" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "signup_assignments" ADD COLUMN "team" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "signup_teams" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "setup_message_id" TEXT,
    "setup_mentions" BOOLEAN NOT NULL DEFAULT false,
    "setup_shows_bench" BOOLEAN NOT NULL DEFAULT false,
    "leader_discord_user_id" TEXT,
    "master_looter_discord_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signup_teams_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "signup_teams_event_id_number_key" ON "signup_teams"("event_id", "number");

-- AddForeignKey
ALTER TABLE "signup_teams" ADD CONSTRAINT "signup_teams_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "signup_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Anyone in a group past the event's raid size (a standby in group 5 of a 20-man raid) goes to the
-- bench: those groups are no longer shown. None of the upcoming events had any on 2026-12-17.
UPDATE "signup_entries" AS e
SET "group_number" = NULL, "group_slot" = NULL
FROM "signup_events" AS ev
WHERE e."event_id" = ev."id"
  AND ev."kind" = 'CHARACTERS'
  AND e."group_number" > CEIL(ev."raid_size" / 5.0);

COMMIT;
