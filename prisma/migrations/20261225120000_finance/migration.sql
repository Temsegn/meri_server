-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('income', 'expense');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('cash', 'bank', 'mobile', 'other');

-- CreateEnum
CREATE TYPE "LoanDirection" AS ENUM ('lent', 'borrowed');

-- CreateEnum
CREATE TYPE "BudgetType" AS ENUM ('progressive', 'oneTime');

-- CreateTable
CREATE TABLE "Transaction" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "TransactionType" NOT NULL,
    "amount" BIGINT NOT NULL,
    "category" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "note" TEXT,
    "method" "PaymentMethod" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Loan" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "direction" "LoanDirection" NOT NULL,
    "person" TEXT NOT NULL,
    "contact" TEXT,
    "amount" BIGINT NOT NULL,
    "date" DATE NOT NULL,
    "dueDate" DATE,
    "method" "PaymentMethod" NOT NULL,
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Loan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoanPayment" (
    "id" UUID NOT NULL,
    "loanId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "amount" BIGINT NOT NULL,
    "date" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "LoanPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Budget" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "month" DATE NOT NULL,
    "type" "BudgetType" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceCategories" (
    "userId" UUID NOT NULL,
    "income" TEXT[],
    "expense" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "FinanceCategories_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "Transaction_userId_revision_idx" ON "Transaction"("userId", "revision");

-- CreateIndex
CREATE INDEX "Loan_userId_revision_idx" ON "Loan"("userId", "revision");

-- CreateIndex
CREATE INDEX "LoanPayment_userId_revision_idx" ON "LoanPayment"("userId", "revision");

-- CreateIndex
CREATE INDEX "Budget_userId_revision_idx" ON "Budget"("userId", "revision");

-- CreateIndex
CREATE INDEX "FinanceCategories_userId_revision_idx" ON "FinanceCategories"("userId", "revision");

-- AddForeignKey
ALTER TABLE "LoanPayment" ADD CONSTRAINT "LoanPayment_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "Loan"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Every write takes the next shared sync revision (see "sync_touch" in 20261222200000_sync_and_habits).
CREATE TRIGGER "Transaction_sync" BEFORE INSERT OR UPDATE ON "Transaction" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "Loan_sync" BEFORE INSERT OR UPDATE ON "Loan" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "LoanPayment_sync" BEFORE INSERT OR UPDATE ON "LoanPayment" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "Budget_sync" BEFORE INSERT OR UPDATE ON "Budget" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "FinanceCategories_sync" BEFORE INSERT OR UPDATE ON "FinanceCategories" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
