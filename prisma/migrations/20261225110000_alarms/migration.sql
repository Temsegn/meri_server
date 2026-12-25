-- CreateTable
CREATE TABLE "Alarm" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "time" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "days" INTEGER[],
    "enabled" BOOLEAN NOT NULL,
    "snoozeMinutes" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Alarm_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Alarm_userId_revision_idx" ON "Alarm"("userId", "revision");


-- Every write takes the next shared sync revision (see "sync_touch" in 20261222200000_sync_and_habits).
CREATE TRIGGER "Alarm_sync" BEFORE INSERT OR UPDATE ON "Alarm" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
