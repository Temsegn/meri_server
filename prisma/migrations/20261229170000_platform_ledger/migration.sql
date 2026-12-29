-- CreateEnum
CREATE TYPE "PlatformEntryKind" AS ENUM ('premium_payment', 'payment_fee', 'invite_reward', 'youtube_reward', 'admin_transfer', 'payout_fee');

-- AlterEnum
ALTER TYPE "WalletEntryKind" ADD VALUE 'admin_transfer';

-- CreateTable
CREATE TABLE "PlatformEntry" (
    "id" UUID NOT NULL,
    "kind" "PlatformEntryKind" NOT NULL,
    "amountSantim" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "userId" UUID,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformEntry_source_key" ON "PlatformEntry"("source");

-- CreateIndex
CREATE INDEX "PlatformEntry_createdAt_idx" ON "PlatformEntry"("createdAt");

-- CreateIndex
CREATE INDEX "PlatformEntry_kind_createdAt_idx" ON "PlatformEntry"("kind", "createdAt");


-- The platform's history so far: every confirmed Premium payment, and every reward paid out of it.
INSERT INTO "PlatformEntry" ("id", "kind", "amountSantim", "source", "userId", "createdAt")
SELECT gen_random_uuid(), 'premium_payment', "amountSantim", 'payment:' || "id", "userId", COALESCE("settledAt", "createdAt")
FROM "Payment" WHERE "status" = 'paid'
ON CONFLICT DO NOTHING;

INSERT INTO "PlatformEntry" ("id", "kind", "amountSantim", "source", "userId", "createdAt")
SELECT gen_random_uuid(), ("kind"::text)::"PlatformEntryKind", -"amountSantim", "source", "userId", "createdAt"
FROM "WalletEntry" WHERE "kind" IN ('invite_reward', 'youtube_reward')
ON CONFLICT DO NOTHING;
