-- The revision now comes from the trigger on insert as well as update. A column default reading the shared sequence
-- isn't something Prisma can describe, and it would keep proposing to drop the sequence.
ALTER TABLE "Habit" ALTER COLUMN "revision" SET DEFAULT 0;
ALTER TABLE "HabitLog" ALTER COLUMN "revision" SET DEFAULT 0;
ALTER TABLE "Challenge" ALTER COLUMN "revision" SET DEFAULT 0;

DROP TRIGGER "Habit_sync" ON "Habit";
DROP TRIGGER "HabitLog_sync" ON "HabitLog";
DROP TRIGGER "Challenge_sync" ON "Challenge";
CREATE TRIGGER "Habit_sync" BEFORE INSERT OR UPDATE ON "Habit" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "HabitLog_sync" BEFORE INSERT OR UPDATE ON "HabitLog" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "Challenge_sync" BEFORE INSERT OR UPDATE ON "Challenge" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
