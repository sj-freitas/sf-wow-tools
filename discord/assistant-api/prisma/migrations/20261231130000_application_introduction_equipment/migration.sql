-- An application: a written introduction, and what the character was wearing (its items and its
-- picture from the armory) in place of the enchant score, which nothing shows any more.
BEGIN;

ALTER TABLE "guild_applications" ADD COLUMN "introduction" TEXT;
ALTER TABLE "guild_applications" ADD COLUMN "equipment" JSONB;
ALTER TABLE "guild_applications" ADD COLUMN "render_url" TEXT;
ALTER TABLE "guild_applications" DROP COLUMN "enchant_points";
ALTER TABLE "guild_applications" DROP COLUMN "enchant_max";

-- Looked up when a message or a forum post is deleted in Discord.
CREATE INDEX "guild_applications_message_id_idx" ON "guild_applications"("message_id");

COMMIT;
