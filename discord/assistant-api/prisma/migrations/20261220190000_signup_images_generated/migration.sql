-- An image under an assignment can now be one Autosort drew (a fight's map with the tanks' names
-- on it) rather than one an officer uploaded. Every image there before this was uploaded, so the
-- default is right for all of them.
ALTER TABLE "signup_images" ADD COLUMN "generated" BOOLEAN NOT NULL DEFAULT false;
