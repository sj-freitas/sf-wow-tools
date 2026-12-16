-- An assignment's raid marker: said after its name in the raid warning ("[Totems] {square}"),
-- tagging which boss (or the totems) it is at a glance. None for every one so far; the lines'
-- own markers, which labelled each job, are gone (they stay in the stored JSON, unread).
BEGIN;

-- AlterTable
ALTER TABLE "signup_assignments" ADD COLUMN "marker" TEXT;

COMMIT;
