-- Loot System plugins as groups (Sérgio, 2026-12-18: a Tuesday alt raid in the same instance
-- must not share the main raid's soft-reserves). Each Loot System plugin now has its own
-- settings (soft-reserves, closing, reminder) and Recurring Events, in its config; an event names
-- the plugin it uses (`loot_plugin_id`, in place of the "Soft-reserve" tick box), and the sheets
-- are per plugin, raid and lockout. The raids keep only their lockout reset.
--
-- No guild had a Loot System plugin when this ran (added a few hours before), so there are no
-- sheets or settings to carry over: any sheet row is dropped (its events lose the link, ON DELETE
-- SET NULL), and the events start with none.
BEGIN;

DELETE FROM "signup_loot_sheets";

-- DropIndex
DROP INDEX "signup_events_loot_enabled_starts_at_idx";

-- DropIndex
DROP INDEX "signup_loot_sheets_closed_shown_closes_at_idx";

-- DropIndex
DROP INDEX "signup_loot_sheets_guild_id_raid_name_lockout_starts_at_key";

-- AlterTable
ALTER TABLE "signup_events" DROP COLUMN "loot_enabled",
ADD COLUMN     "loot_plugin_id" UUID;

-- AlterTable
ALTER TABLE "signup_raid_configs" DROP COLUMN "close_minutes",
DROP COLUMN "loot_system",
DROP COLUMN "remind_minutes",
DROP COLUMN "soft_reserves";

-- AlterTable
ALTER TABLE "signup_loot_sheets" ADD COLUMN     "plugin_id" UUID NOT NULL;

-- CreateIndex
CREATE INDEX "signup_events_loot_plugin_id_starts_at_idx" ON "signup_events"("loot_plugin_id", "starts_at");

-- CreateIndex
CREATE INDEX "signup_loot_sheets_guild_id_closed_shown_closes_at_idx" ON "signup_loot_sheets"("guild_id", "closed_shown", "closes_at");

-- CreateIndex
CREATE UNIQUE INDEX "signup_loot_sheets_plugin_id_raid_name_lockout_starts_at_key" ON "signup_loot_sheets"("plugin_id", "raid_name", "lockout_starts_at");

COMMIT;
