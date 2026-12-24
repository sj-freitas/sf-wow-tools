-- The way a boss is being fought, for a boss whose raid config gives more than one
-- ("4 tanks", "3 tanks" for the Council of Thorns). Null for every other assignment.
ALTER TABLE "signup_assignments" ADD COLUMN "strategy" TEXT;
