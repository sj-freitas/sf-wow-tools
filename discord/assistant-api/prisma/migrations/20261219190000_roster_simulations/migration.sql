-- A Roster Simulator: a raid setup with nobody signing up, for Officers to try compositions with.
-- Its bench is read from the guild's roster each time it is opened (every character that passes
-- the filters), so only the filters, the size and the arrangement are stored here.
-- CreateTable
CREATE TABLE "roster_simulations" (
    "id" UUID NOT NULL,
    "guild_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "raid_size" INTEGER NOT NULL DEFAULT 40,
    "min_level" INTEGER,
    "allowed_attribute_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "excluded_attribute_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "placements" JSONB,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roster_simulations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "roster_simulations_guild_id_idx" ON "roster_simulations"("guild_id");

-- AddForeignKey
ALTER TABLE "roster_simulations" ADD CONSTRAINT "roster_simulations_guild_id_fkey" FOREIGN KEY ("guild_id") REFERENCES "guilds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
