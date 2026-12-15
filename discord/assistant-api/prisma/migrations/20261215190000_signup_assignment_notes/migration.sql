-- An assignment's notes: Markdown said only in its Discord message, under the lines (how to do
-- it, where to stand). The raid warning in game has only the lines. Empty for every one so far.
BEGIN;

-- AlterTable
ALTER TABLE "signup_assignments" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';

COMMIT;
