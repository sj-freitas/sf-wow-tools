-- Event sign-ups: the criteria can also leave flags out (prisma/signup.prisma,
-- src/signup/signup-criteria.ts): guild attributes ("PuG", …) a character must have none of.
-- Empty for every event that exists, so each keeps behaving exactly as before. Only touches
-- signup_events. Undone by prisma/rollback/20261015090000_signup.down.sql with the rest.
BEGIN;

-- AlterTable
ALTER TABLE "signup_events" ADD COLUMN "excluded_attribute_ids" UUID[] DEFAULT ARRAY[]::UUID[];

COMMIT;
