-- CreateEnum
CREATE TYPE "Language" AS ENUM ('en', 'am');

-- CreateEnum
CREATE TYPE "Calendar" AS ENUM ('gregorian', 'ethiopian');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "calendar" "Calendar" NOT NULL DEFAULT 'gregorian',
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "language" "Language" NOT NULL DEFAULT 'en';

