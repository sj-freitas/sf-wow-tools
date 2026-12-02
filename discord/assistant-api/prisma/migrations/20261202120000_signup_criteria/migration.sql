-- Event sign-ups: the optional criteria an event can put on who may sign up
-- (prisma/signup.prisma, src/signup/signup-criteria.ts): a minimum character level and the guild
-- attributes ("Main", "Switcher", …) a character needs one of. Null and an empty list mean no
-- restriction, so every event that exists keeps behaving exactly as before. Only touches
-- signup_events. Undone by prisma/rollback/20261015090000_signup.down.sql with the rest.
BEGIN;

-- AlterTable
ALTER TABLE "signup_events" ADD COLUMN "min_level" INTEGER,
ADD COLUMN "allowed_attribute_ids" UUID[] DEFAULT ARRAY[]::UUID[];

COMMIT;
