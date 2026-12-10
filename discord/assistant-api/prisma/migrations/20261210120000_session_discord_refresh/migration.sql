-- Sessions keep Discord's refresh token, so the Discord access token behind them (a week long) is
-- renewed instead of ending the session, and MCP clients stay connected while they are used.
-- `discord_grant_id` ties together the sessions made from one Discord login (the browser's and
-- the MCP clients it connected), which share that token. Both columns are null for sessions from
-- before this, which end with their Discord token as they did.
BEGIN;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN "discord_refresh_token" TEXT,
ADD COLUMN "discord_grant_id" UUID;

-- CreateIndex
CREATE INDEX "sessions_discord_grant_id_idx" ON "sessions"("discord_grant_id");

COMMIT;
