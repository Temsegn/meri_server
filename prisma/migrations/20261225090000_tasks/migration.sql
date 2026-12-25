-- CreateEnum
CREATE TYPE "TaskPriority" AS ENUM ('high', 'medium', 'low');

-- CreateTable
CREATE TABLE "Task" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "time" TEXT,
    "priority" "TaskPriority" NOT NULL,
    "category" TEXT,
    "description" TEXT,
    "reminder" BOOLEAN NOT NULL,
    "important" BOOLEAN NOT NULL,
    "done" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReview" (
    "userId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "completed" TEXT NOT NULL,
    "missed" TEXT NOT NULL,
    "wentWell" TEXT NOT NULL,
    "improve" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "DailyReview_pkey" PRIMARY KEY ("userId","date")
);

-- CreateIndex
CREATE INDEX "Task_userId_revision_idx" ON "Task"("userId", "revision");

-- CreateIndex
CREATE INDEX "DailyReview_userId_revision_idx" ON "DailyReview"("userId", "revision");


-- Every write takes the next shared sync revision (see "sync_touch" in 20261222200000_sync_and_habits).
CREATE TRIGGER "Task_sync" BEFORE INSERT OR UPDATE ON "Task" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "DailyReview_sync" BEFORE INSERT OR UPDATE ON "DailyReview" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
