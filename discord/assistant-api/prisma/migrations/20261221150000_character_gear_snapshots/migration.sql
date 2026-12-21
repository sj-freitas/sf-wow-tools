-- What a character was wearing, and which spec it was in, at a point in time: snapshots the
-- background armory sync writes, so the gear and its derived stats can be read server-side
-- instead of being computed live on every view of a character's page.
-- A row is written only when the gear or the talents changed (`hash`); an unchanged pass moves
-- `last_seen_at` on the newest row instead. `defense`, `health` and `armor` are lifted out of
-- `statistics` so they can be sorted and filtered on without opening the JSON.
-- CreateTable
CREATE TABLE "character_gear_snapshots" (
    "id" UUID NOT NULL,
    "character_id" UUID NOT NULL,
    "spec" TEXT,
    "spec_role" "Role",
    "specs" JSONB,
    "equipment" JSONB NOT NULL,
    "statistics" JSONB,
    "defense" INTEGER,
    "health" INTEGER,
    "armor" INTEGER,
    "hash" TEXT NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "character_gear_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "character_gear_snapshots_character_id_taken_at_idx" ON "character_gear_snapshots"("character_id", "taken_at" DESC);

-- CreateIndex
CREATE INDEX "character_gear_snapshots_character_id_spec_taken_at_idx" ON "character_gear_snapshots"("character_id", "spec", "taken_at" DESC);

-- AddForeignKey
ALTER TABLE "character_gear_snapshots" ADD CONSTRAINT "character_gear_snapshots_character_id_fkey" FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
