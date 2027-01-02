-- What the new admin site needs: Premium plans that can be added and edited, feedback from users, messages to chosen
-- people and how they are shown, course categories and files. Every step works with a server still running the
-- previous version during the deploy.

-- Premium plans: the two fixed ones move here with today's prices. The "PremiumPlan" type and the two price columns
-- stay for the previous version; drop them in a later migration.
CREATE TABLE "Plan" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "months" INTEGER NOT NULL,
  "priceSantim" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);
INSERT INTO "Plan" ("id", "name", "months", "priceSantim") VALUES
  ('SIX_MONTHS', '6 months', 6, COALESCE((SELECT "sixMonthsPriceSantim" FROM "AppSettings" WHERE "id" = 1), 42000)),
  ('ONE_YEAR', '1 year', 12, COALESCE((SELECT "oneYearPriceSantim" FROM "AppSettings" WHERE "id" = 1), 70000));

ALTER TABLE "PremiumPeriod" ALTER COLUMN "plan" TYPE TEXT USING "plan"::text;
ALTER TABLE "Payment" ALTER COLUMN "plan" TYPE TEXT USING "plan"::text;
ALTER TABLE "Payment" ADD COLUMN "months" INTEGER;
UPDATE "Payment" SET "months" = CASE "plan" WHEN 'ONE_YEAR' THEN 12 ELSE 6 END;

-- Messages
CREATE TYPE "MessageKind" AS ENUM ('phone', 'full', 'app');
ALTER TABLE "Broadcast" ADD COLUMN "kind" "MessageKind" NOT NULL DEFAULT 'app', ADD COLUMN "userIds" UUID[];
ALTER TABLE "Notification" ADD COLUMN "kind" "MessageKind";

-- Feedback
CREATE TYPE "FeedbackKind" AS ENUM ('problem', 'idea', 'thanks');
CREATE TABLE "Feedback" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "kind" "FeedbackKind" NOT NULL,
  "text" TEXT NOT NULL,
  "doneAt" TIMESTAMP(3),
  "reply" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Feedback_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Feedback_createdAt_idx" ON "Feedback"("createdAt");
CREATE INDEX "Feedback_userId_createdAt_idx" ON "Feedback"("userId", "createdAt");

-- Courses
ALTER TABLE "Course" ADD COLUMN "category" TEXT NOT NULL DEFAULT '';
CREATE TABLE "CourseFile" (
  "id" UUID NOT NULL,
  "courseId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "ready" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourseFile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CourseFile_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CourseFile_courseId_createdAt_idx" ON "CourseFile"("courseId", "createdAt");

-- One admin's own activity
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
