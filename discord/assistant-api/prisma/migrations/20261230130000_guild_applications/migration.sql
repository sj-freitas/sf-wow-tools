-- Guild applications (prisma/applications.prisma, src/applications): where a guild's `/apply`
-- applications go and the tags their characters get (application_settings), the applications
-- themselves (guild_applications), and a new kind of guild problem for a channel the bot can't
-- post in. With them, the Officers' log of what changed about a character in a guild
-- (prisma/character-log.prisma). All new: nothing changes until an Officer picks a channel on the
-- Applications tab, and the log starts empty. One transaction (the new problem_source value is not
-- used in it, which Postgres allows).
BEGIN;

-- CreateEnum
CREATE TYPE "application_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "character_log_kind" AS ENUM ('ROSTER', 'DETAILS', 'ROLES', 'TAGS', 'NOTE', 'APPLICATION');

-- AlterEnum
ALTER TYPE "problem_source" ADD VALUE 'APPLICATION';

-- CreateTable
CREATE TABLE "application_settings" (
    "guild_id" UUID NOT NULL,
    "public_server_id" TEXT,
    "public_channel_id" TEXT,
    "private_server_id" TEXT,
    "private_channel_id" TEXT,
    "applicant_attribute_id" UUID,
    "rejected_attribute_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_settings_pkey" PRIMARY KEY ("guild_id")
);

-- CreateTable
CREATE TABLE "guild_applications" (
    "id" UUID NOT NULL,
    "guild_id" UUID NOT NULL,
    "character_id" UUID,
    "character_name" TEXT NOT NULL,
    "character_class" TEXT NOT NULL,
    "character_level" INTEGER NOT NULL,
    "applicant_discord_id" TEXT NOT NULL,
    "applicant_name" TEXT NOT NULL,
    "primary_role" "Role" NOT NULL,
    "optional_role" "Role",
    "referral" TEXT,
    "is_private" BOOLEAN NOT NULL,
    "enchant_points" INTEGER,
    "enchant_max" INTEGER,
    "status" "application_status" NOT NULL DEFAULT 'PENDING',
    "server_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "decided_at" TIMESTAMP(3),
    "decided_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guild_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "character_log_entries" (
    "id" UUID NOT NULL,
    "guild_id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "kind" "character_log_kind" NOT NULL,
    "text" TEXT NOT NULL,
    "by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "character_log_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guild_applications_guild_id_created_at_idx" ON "guild_applications"("guild_id", "created_at");

-- CreateIndex
CREATE INDEX "guild_applications_character_id_idx" ON "guild_applications"("character_id");

-- CreateIndex
CREATE INDEX "character_log_entries_guild_id_character_id_created_at_idx" ON "character_log_entries"("guild_id", "character_id", "created_at");

-- AddForeignKey
ALTER TABLE "application_settings" ADD CONSTRAINT "application_settings_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_settings" ADD CONSTRAINT "application_settings_applicant_attribute_id_fkey" FOREIGN KEY ("applicant_attribute_id") REFERENCES "guild_attributes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_settings" ADD CONSTRAINT "application_settings_rejected_attribute_id_fkey" FOREIGN KEY ("rejected_attribute_id") REFERENCES "guild_attributes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_applications" ADD CONSTRAINT "guild_applications_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guild_applications" ADD CONSTRAINT "guild_applications_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_log_entries" ADD CONSTRAINT "character_log_entries_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "character_log_entries" ADD CONSTRAINT "character_log_entries_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
