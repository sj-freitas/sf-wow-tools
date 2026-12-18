-- Event sign-ups' loot system (prisma/signup.prisma, src/signup/loot): each raid's settings on
-- the Raid Instance Config tab (signup_raid_configs), one soft-reserve sheet per raid and lockout
-- shared by its events (signup_loot_sheets), the event's "Soft-reserve" tick box and its
-- reminder, and the Loot System plugin kind. Every existing event keeps loot_enabled false, so
-- nothing changes until an Officer turns it on. One transaction (the new plugin_kind value is not
-- used in it, which Postgres allows). Undone by prisma/rollback/20261015090000_signup.down.sql
-- with the rest of sign-ups.
BEGIN;

-- CreateEnum
CREATE TYPE "signup_loot_system" AS ENUM ('NONE', 'SOFTRES');

-- AlterEnum
ALTER TYPE "plugin_kind" ADD VALUE 'LOOT_SYSTEM';

-- AlterTable
ALTER TABLE "signup_events" ADD COLUMN     "loot_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "loot_reminder_content" TEXT,
ADD COLUMN     "loot_reminder_final" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "loot_reminder_message_id" TEXT,
ADD COLUMN     "loot_sheet_id" UUID;

-- CreateTable
CREATE TABLE "signup_raid_configs" (
    "id" UUID NOT NULL,
    "guild_id" UUID NOT NULL,
    "raid_name" TEXT NOT NULL,
    "loot_system" "signup_loot_system" NOT NULL DEFAULT 'NONE',
    "soft_reserves" INTEGER NOT NULL DEFAULT 1,
    "close_minutes" INTEGER NOT NULL DEFAULT 5,
    "remind_minutes" INTEGER NOT NULL DEFAULT 60,
    "reset_weekday" INTEGER NOT NULL DEFAULT 3,
    "reset_time" TEXT NOT NULL DEFAULT '05:00',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signup_raid_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signup_loot_sheets" (
    "id" UUID NOT NULL,
    "guild_id" UUID NOT NULL,
    "raid_name" TEXT NOT NULL,
    "lockout_starts_at" TIMESTAMP(3) NOT NULL,
    "system" "signup_loot_system" NOT NULL,
    "external_id" TEXT,
    "admin_token" TEXT,
    "soft_reserves" INTEGER NOT NULL,
    "closes_at" TIMESTAMP(3) NOT NULL,
    "closed_shown" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signup_loot_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "signup_raid_configs_guild_id_raid_name_key" ON "signup_raid_configs"("guild_id", "raid_name");

-- CreateIndex
CREATE INDEX "signup_loot_sheets_closed_shown_closes_at_idx" ON "signup_loot_sheets"("closed_shown", "closes_at");

-- CreateIndex
CREATE UNIQUE INDEX "signup_loot_sheets_guild_id_raid_name_lockout_starts_at_key" ON "signup_loot_sheets"("guild_id", "raid_name", "lockout_starts_at");

-- CreateIndex
CREATE INDEX "signup_events_loot_enabled_starts_at_idx" ON "signup_events"("loot_enabled", "starts_at");

-- AddForeignKey
ALTER TABLE "signup_events" ADD CONSTRAINT "signup_events_loot_sheet_id_fkey" FOREIGN KEY ("loot_sheet_id") REFERENCES "signup_loot_sheets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signup_raid_configs" ADD CONSTRAINT "signup_raid_configs_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signup_loot_sheets" ADD CONSTRAINT "signup_loot_sheets_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
