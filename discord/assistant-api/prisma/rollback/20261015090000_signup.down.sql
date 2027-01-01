-- Removes the event sign-up feature's data and tables: the reverse of
-- prisma/migrations/20261015090000_signup, 20261016090000_signup_archive,
-- 20261017090000_signup_event_kind, 20261018090000_signup_schedule,
-- 20261019090000_signup_raid_roles, 20261023090000_signup_discord_post_id,
-- 20261027140000_signup_invites_at, 20261202120000_signup_criteria,
-- 20261214120000_signup_blessings, 20261214170000_signup_raid_size,
-- 20261215170000_signup_setup_bench, 20261215190000_signup_assignment_notes,
-- 20261216120000_signup_assignment_marker, 20261217120000_signup_teams,
-- 20261218160000_signup_loot, 20261218180000_signup_loot_groups,
-- 20261218200000_signup_loot_fixed_resets, 20261219120000_signup_excluded_flags,
-- 20261220190000_signup_images_generated, 20261221160000_signup_assignment_strategy and
-- 20261231100000_signup_raids. Outside the signup_* tables it only removes the guilds' Recurring Event and Loot System plugins (sign-ups' plugin kinds); the RECURRING_EVENT
-- and LOOT_SYSTEM values of plugin_kind stay, unused (Postgres can't drop an enum value).
-- (signup_raid_configs, gone since 20261218200000, is dropped if it is still there.)
--
-- Run it (with DATABASE_URL set) from discord/assistant-api:
--   npx prisma db execute --file prisma/rollback/20261015090000_signup.down.sql
-- then take the code out as the README's "Removing the sign-up feature" says. It also forgets
-- the migration, so deploying the old code afterwards is clean, and deploying the feature again
-- re-creates everything (empty).
--
-- This deletes every event, sign-up, setup and assignment for good.
BEGIN;

DELETE FROM "guild_plugins" WHERE "kind" IN ('RECURRING_EVENT', 'LOOT_SYSTEM');

DROP TABLE IF EXISTS "signup_raid_places";
DROP TABLE IF EXISTS "signup_raids";
DROP TABLE IF EXISTS "signup_teams";
DROP TABLE IF EXISTS "signup_images";
DROP TABLE IF EXISTS "signup_assignments";
DROP TABLE IF EXISTS "signup_contacts";
DROP TABLE IF EXISTS "signup_entries";
DROP TABLE IF EXISTS "signup_events";
DROP TABLE IF EXISTS "signup_loot_sheets";
DROP TABLE IF EXISTS "signup_raid_configs";
DROP TABLE IF EXISTS "signup_settings";

DROP TYPE IF EXISTS "signup_assignment_scope";
DROP TYPE IF EXISTS "signup_event_kind";
DROP TYPE IF EXISTS "signup_lock_mode";
DROP TYPE IF EXISTS "signup_status";
DROP TYPE IF EXISTS "signup_loot_system";

DELETE FROM "_prisma_migrations"
  WHERE "migration_name" IN (
    '20261015090000_signup',
    '20261016090000_signup_archive',
    '20261017090000_signup_event_kind',
    '20261018090000_signup_schedule',
    '20261019090000_signup_raid_roles',
    '20261023090000_signup_discord_post_id',
    '20261027140000_signup_invites_at',
    '20261202120000_signup_criteria',
    '20261214120000_signup_blessings',
    '20261214170000_signup_raid_size',
    '20261215170000_signup_setup_bench',
    '20261215190000_signup_assignment_notes',
    '20261216120000_signup_assignment_marker',
    '20261217120000_signup_teams',
    '20261218160000_signup_loot',
    '20261218180000_signup_loot_groups',
    '20261218200000_signup_loot_fixed_resets',
    '20261219120000_signup_excluded_flags',
    '20261220190000_signup_images_generated',
    '20261221160000_signup_assignment_strategy',
    '20261231100000_signup_raids',
    '20270101120000_signup_loot_url'
  );

COMMIT;
