-- Tombstone pruning and code cleanup filter on these columns; without them each run scans the whole table.
-- CreateIndex
CREATE INDEX "Alarm_deletedAt_idx" ON "Alarm"("deletedAt");

-- CreateIndex
CREATE INDEX "Budget_deletedAt_idx" ON "Budget"("deletedAt");

-- CreateIndex
CREATE INDEX "Challenge_deletedAt_idx" ON "Challenge"("deletedAt");

-- CreateIndex
CREATE INDEX "DailyReview_deletedAt_idx" ON "DailyReview"("deletedAt");

-- CreateIndex
CREATE INDEX "Food_deletedAt_idx" ON "Food"("deletedAt");

-- CreateIndex
CREATE INDEX "Habit_deletedAt_idx" ON "Habit"("deletedAt");

-- CreateIndex
CREATE INDEX "HabitLog_deletedAt_idx" ON "HabitLog"("deletedAt");

-- CreateIndex
CREATE INDEX "Loan_deletedAt_idx" ON "Loan"("deletedAt");

-- CreateIndex
CREATE INDEX "LoanPayment_deletedAt_idx" ON "LoanPayment"("deletedAt");

-- CreateIndex
CREATE INDEX "Note_deletedAt_idx" ON "Note"("deletedAt");

-- CreateIndex
CREATE INDEX "PhoneCode_createdAt_idx" ON "PhoneCode"("createdAt");

-- CreateIndex
CREATE INDEX "PlannedMeal_deletedAt_idx" ON "PlannedMeal"("deletedAt");

-- CreateIndex
CREATE INDEX "Task_deletedAt_idx" ON "Task"("deletedAt");

-- CreateIndex
CREATE INDEX "Transaction_deletedAt_idx" ON "Transaction"("deletedAt");

-- CreateIndex
CREATE INDEX "UserFile_deletedAt_idx" ON "UserFile"("deletedAt");

