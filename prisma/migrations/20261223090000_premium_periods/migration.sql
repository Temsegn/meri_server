-- CreateEnum
CREATE TYPE "PremiumPlan" AS ENUM ('SIX_MONTHS', 'ONE_YEAR');

-- CreateTable
CREATE TABLE "PremiumPeriod" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "plan" "PremiumPlan" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PremiumPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PremiumPeriod_source_key" ON "PremiumPeriod"("source");

-- CreateIndex
CREATE INDEX "PremiumPeriod_userId_endsAt_idx" ON "PremiumPeriod"("userId", "endsAt");

