-- One raid night's kit audit, made from the combat log an officer uploaded: who turned up, what
-- they wore and what they had up at each pull. The whole report lives in `report`; the columns
-- beside it are what listing the nights needs. `(guild_id, raided_at)` is unique so uploading the
-- same night again replaces its report instead of adding a second one.
-- CreateTable
CREATE TABLE "raid_audits" (
    "id" UUID NOT NULL,
    "guild_id" UUID NOT NULL,
    "raid_name" TEXT,
    "raided_at" TIMESTAMP(3) NOT NULL,
    "raid_size" INTEGER NOT NULL,
    "bosses" INTEGER NOT NULL,
    "kills" INTEGER NOT NULL,
    "wipes" INTEGER NOT NULL,
    "raider_count" INTEGER NOT NULL,
    "percent" INTEGER NOT NULL,
    "report" JSONB NOT NULL,
    "file_name" TEXT,
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "raid_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "raid_audits_guild_id_raided_at_key" ON "raid_audits"("guild_id", "raided_at");

-- CreateIndex
CREATE INDEX "raid_audits_guild_id_raided_at_idx" ON "raid_audits"("guild_id", "raided_at");

-- AddForeignKey
ALTER TABLE "raid_audits" ADD CONSTRAINT "raid_audits_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
