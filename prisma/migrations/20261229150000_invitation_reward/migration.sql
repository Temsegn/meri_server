-- AlterTable
ALTER TABLE "Invitation" ADD COLUMN "rewardSantim" INTEGER;

-- Every reward paid so far was ETB 50, the only amount there has been.
UPDATE "Invitation" SET "rewardSantim" = 5000 WHERE "rewardedAt" IS NOT NULL;
