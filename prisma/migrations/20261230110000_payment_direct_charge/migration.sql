-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "method" TEXT,
ADD COLUMN "requestKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_userId_requestKey_key" ON "Payment"("userId", "requestKey");
