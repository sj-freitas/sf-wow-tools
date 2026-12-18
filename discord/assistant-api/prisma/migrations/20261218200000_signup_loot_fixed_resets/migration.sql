-- Loot System: raid lockouts reset at a fixed time per region (loot-rules.ts `LOCKOUT_RESETS`:
-- EU on Wednesday, US on Tuesday), not a setting, so the Raid Instance Config tab and its table
-- go. Each sheet keeps the link text its events' posts show (its Loot System's link text or name).
BEGIN;

-- DropForeignKey
ALTER TABLE "signup_raid_configs" DROP CONSTRAINT "signup_raid_configs_guild_id_fkey";

-- AlterTable
ALTER TABLE "signup_loot_sheets" ADD COLUMN     "link_text" TEXT NOT NULL DEFAULT '';

-- DropTable
DROP TABLE "signup_raid_configs";

COMMIT;
