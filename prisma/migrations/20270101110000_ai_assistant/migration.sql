-- The AI assistant: what a super admin sets, and one row per request to count limits and cost. No message is stored.
ALTER TABLE "AppSettings"
  ADD COLUMN "aiEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "aiFreeAsks" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "aiPremiumPerDay" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "aiPremiumPerMonth" INTEGER;

CREATE TYPE "AiUsageKind" AS ENUM ('ask', 'transcription');

CREATE TABLE "AiUsage" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "kind" "AiUsageKind" NOT NULL,
  "inputTokens" INTEGER NOT NULL DEFAULT 0,
  "outputTokens" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiUsage_userId_kind_createdAt_idx" ON "AiUsage"("userId", "kind", "createdAt");
