-- AlterTable
ALTER TABLE "Withdrawal" ADD COLUMN "requestKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Withdrawal_userId_requestKey_key" ON "Withdrawal"("userId", "requestKey");
