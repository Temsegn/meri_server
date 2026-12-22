-- core/sync: one sequence orders every synced change; a trigger gives each written row the next number.
CREATE SEQUENCE "sync_revision";

CREATE FUNCTION "sync_touch"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."revision" := nextval('sync_revision');
  RETURN NEW;
END
$$;

-- CreateEnum
CREATE TYPE "HabitKind" AS ENUM ('good', 'reduce');

-- CreateEnum
CREATE TYPE "HabitTarget" AS ENUM ('check', 'quantity', 'duration');

-- CreateTable
CREATE TABLE "SyncWatermark" (
    "scope" TEXT NOT NULL,
    "revision" BIGINT NOT NULL,

    CONSTRAINT "SyncWatermark_pkey" PRIMARY KEY ("scope")
);

-- CreateTable
CREATE TABLE "Habit" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "HabitKind" NOT NULL,
    "category" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "days" INTEGER[],
    "targetType" "HabitTarget" NOT NULL,
    "target" INTEGER NOT NULL,
    "unit" TEXT,
    "reminder" TEXT,
    "startDate" DATE NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT nextval('sync_revision'::regclass),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Habit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HabitLog" (
    "habitId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "userId" UUID NOT NULL,
    "value" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT nextval('sync_revision'::regclass),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "HabitLog_pkey" PRIMARY KEY ("habitId","date")
);

-- CreateTable
CREATE TABLE "Challenge" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "duration" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "habitId" UUID,
    "completedDates" DATE[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT nextval('sync_revision'::regclass),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Challenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Habit_userId_revision_idx" ON "Habit"("userId", "revision");

-- CreateIndex
CREATE INDEX "HabitLog_userId_revision_idx" ON "HabitLog"("userId", "revision");

-- CreateIndex
CREATE INDEX "Challenge_userId_revision_idx" ON "Challenge"("userId", "revision");

-- AddForeignKey
ALTER TABLE "HabitLog" ADD CONSTRAINT "HabitLog_habitId_fkey" FOREIGN KEY ("habitId") REFERENCES "Habit"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Every update takes a new revision, so pulls see it (inserts use the column default).
CREATE TRIGGER "Habit_sync" BEFORE UPDATE ON "Habit" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "HabitLog_sync" BEFORE UPDATE ON "HabitLog" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "Challenge_sync" BEFORE UPDATE ON "Challenge" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
