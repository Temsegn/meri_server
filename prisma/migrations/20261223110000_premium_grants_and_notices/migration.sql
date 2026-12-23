-- AlterTable
ALTER TABLE "PremiumPeriod" ADD COLUMN     "endedNoticeAt" TIMESTAMP(3),
ADD COLUMN     "endingNoticeAt" TIMESTAMP(3),
ALTER COLUMN "plan" DROP NOT NULL;

