-- Several raids on one event (Onyxia with everyone, then Barrow Deeps in two teams): each with its
-- own place, raid size, Loot System, teams, groups and assignments. An event's first raid stays its
-- own fields, so every event so far is unchanged; each later one is a row in signup_raids.
BEGIN;

-- AlterTable
ALTER TABLE "signup_teams" ADD COLUMN "raid" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "signup_assignments" ADD COLUMN "raid" INTEGER NOT NULL DEFAULT 1;

-- DropIndex
DROP INDEX "signup_teams_event_id_number_key";

-- CreateIndex
CREATE UNIQUE INDEX "signup_teams_event_id_raid_number_key" ON "signup_teams"("event_id", "raid", "number");

-- CreateTable
CREATE TABLE "signup_raids" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "location" TEXT NOT NULL,
    "raid_size" INTEGER NOT NULL DEFAULT 40,
    "loot_plugin_id" UUID,
    "loot_sheet_id" UUID,
    "loot_reminder_message_id" TEXT,
    "loot_reminder_content" TEXT,
    "loot_reminder_final" BOOLEAN NOT NULL DEFAULT false,
    "setup_message_id" TEXT,
    "setup_mentions" BOOLEAN NOT NULL DEFAULT false,
    "setup_shows_bench" BOOLEAN NOT NULL DEFAULT false,
    "leader_discord_user_id" TEXT,
    "master_looter_discord_user_id" TEXT,
    "blessings" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signup_raids_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signup_raid_places" (
    "raid_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "team" INTEGER NOT NULL DEFAULT 1,
    "group_number" INTEGER NOT NULL,
    "group_slot" INTEGER NOT NULL,

    CONSTRAINT "signup_raid_places_pkey" PRIMARY KEY ("raid_id","entry_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "signup_raids_event_id_number_key" ON "signup_raids"("event_id", "number");

-- CreateIndex
CREATE INDEX "signup_raids_loot_plugin_id_idx" ON "signup_raids"("loot_plugin_id");

-- CreateIndex
CREATE INDEX "signup_raid_places_entry_id_idx" ON "signup_raid_places"("entry_id");

-- AddForeignKey
ALTER TABLE "signup_raids" ADD CONSTRAINT "signup_raids_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "signup_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signup_raids" ADD CONSTRAINT "signup_raids_loot_sheet_id_fkey" FOREIGN KEY ("loot_sheet_id") REFERENCES "signup_loot_sheets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signup_raid_places" ADD CONSTRAINT "signup_raid_places_raid_id_fkey" FOREIGN KEY ("raid_id") REFERENCES "signup_raids"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signup_raid_places" ADD CONSTRAINT "signup_raid_places_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "signup_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A Recurring Event now says which Loot System each of its raids uses, instead of a Loot System
-- listing the Recurring Events it covers (which gave all of an event's raids the same one). Each
-- keeps the one that listed it. The old list stays in the Loot Systems' config, read by nothing,
-- until they are next saved.
UPDATE "guild_plugins" AS recurring
SET "config" = jsonb_set(recurring."config", '{lootPluginId}', to_jsonb(loot."id"::text))
FROM "guild_plugins" AS loot
WHERE recurring."kind" = 'RECURRING_EVENT'
  AND loot."kind" = 'LOOT_SYSTEM'
  AND loot."guild_id" = recurring."guild_id"
  AND loot."config" -> 'recurringEventIds' ? recurring."id"::text;

COMMIT;
