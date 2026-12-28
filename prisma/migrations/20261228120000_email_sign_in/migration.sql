-- Email sign-in replaces phone + SMS (decided 28 Dec 2026). App accounts made with a phone number have no email,
-- so they are removed with all their data (fresh start). Super admins already have an email and are kept.
-- The audit log is never edited or deleted.

-- A super admin without an email (only possible by editing the database by hand) is kept, under a placeholder
-- address that can never receive mail; another super admin invites them again with a real email.
UPDATE "User" SET email = 'admin-' || id || '@no-email.invalid' WHERE role <> 'USER' AND email IS NULL;

CREATE TEMP TABLE gone AS SELECT id FROM "User" WHERE role = 'USER';

-- Module tables keep userId without a foreign key, so each is cleared on its own.
DELETE FROM "DeviceToken" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Notification" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "NotificationSettings" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "HabitLog" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Habit" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Challenge" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Task" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "DailyReview" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Note" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Alarm" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "LoanPayment" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Loan" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Transaction" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Budget" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "FinanceCategories" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "PlannedMeal" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Food" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "FoodFavorites" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "UserFile" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "PremiumPeriod" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Payment" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Vault" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Withdrawal" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "WalletEntry" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "InviteCode" WHERE "userId" IN (SELECT id FROM gone);
DELETE FROM "Invitation" WHERE "invitedId" IN (SELECT id FROM gone) OR "inviterId" IN (SELECT id FROM gone);
DELETE FROM "CourseStepDone" WHERE "userId" IN (SELECT id FROM gone);
-- Credential and Session go with the user (ON DELETE CASCADE).
DELETE FROM "User" WHERE id IN (SELECT id FROM gone);
DROP TABLE gone;

-- Phone codes are short-lived; the email codes table replaces them.
DROP TABLE "PhoneCode";

CREATE TABLE "EmailCode" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailCode_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EmailCode_email_createdAt_idx" ON "EmailCode"("email", "createdAt");
CREATE INDEX "EmailCode_createdAt_idx" ON "EmailCode"("createdAt");

ALTER TABLE "AdminInvite" DROP COLUMN "phone";

ALTER TABLE "User" ALTER COLUMN "phone" DROP NOT NULL,
ALTER COLUMN "email" SET NOT NULL;
