-- CreateEnum
CREATE TYPE "YoutubeCheckStatus" AS ENUM ('pending', 'subscribed', 'not_subscribed', 'email_mismatch', 'account_used', 'failed');

-- CreateEnum
CREATE TYPE "PointEntryKind" AS ENUM ('ad_reward');

-- AlterEnum
ALTER TYPE "WalletEntryKind" ADD VALUE 'youtube_reward';

-- CreateTable
CREATE TABLE "AppSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "sixMonthsPriceSantim" INTEGER NOT NULL DEFAULT 42000,
    "oneYearPriceSantim" INTEGER NOT NULL DEFAULT 70000,
    "inviteRewardSantim" INTEGER NOT NULL DEFAULT 5000,
    "youtubeRewardSantim" INTEGER NOT NULL DEFAULT 500,
    "youtubeChannelId" TEXT,
    "youtubeChannelName" TEXT,
    "adPoints" INTEGER NOT NULL DEFAULT 10,
    "adsPerDay" INTEGER NOT NULL DEFAULT 10,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YoutubeCheck" (
    "userId" UUID NOT NULL,
    "channelId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "googleId" TEXT,
    "status" "YoutubeCheckStatus" NOT NULL DEFAULT 'pending',
    "stateHash" TEXT,
    "stateExpiresAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "rewardSantim" INTEGER,
    "rewardedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YoutubeCheck_pkey" PRIMARY KEY ("userId","channelId")
);

-- CreateTable
CREATE TABLE "PointEntry" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "points" INTEGER NOT NULL,
    "kind" "PointEntryKind" NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PointEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "YoutubeCheck_stateHash_key" ON "YoutubeCheck"("stateHash");

-- CreateIndex
CREATE UNIQUE INDEX "YoutubeCheck_channelId_googleId_key" ON "YoutubeCheck"("channelId", "googleId");

-- CreateIndex
CREATE UNIQUE INDEX "PointEntry_source_key" ON "PointEntry"("source");

-- CreateIndex
CREATE INDEX "PointEntry_userId_createdAt_idx" ON "PointEntry"("userId", "createdAt");


-- The one settings row, at today's prices and rewards.
ALTER TABLE "AppSettings" ADD CONSTRAINT "AppSettings_single_row" CHECK ("id" = 1);
INSERT INTO "AppSettings" ("id", "updatedAt") VALUES (1, CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING;
