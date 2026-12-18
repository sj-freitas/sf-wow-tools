-- A small number per character for short links to its page (/short?c=<n>): given in order, never
-- reused. Existing characters get theirs now.
ALTER TABLE "characters" ADD COLUMN "short_id" SERIAL NOT NULL;

CREATE UNIQUE INDEX "characters_short_id_key" ON "characters"("short_id");
