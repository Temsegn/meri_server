-- CreateEnum
CREATE TYPE "FileStatus" AS ENUM ('uploading', 'ready');

-- CreateTable
CREATE TABLE "UserFile" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "folder" TEXT,
    "status" "FileStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "UserFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UserFile_userId_revision_idx" ON "UserFile"("userId", "revision");


-- Every write takes the next shared sync revision (see "sync_touch" in 20261222200000_sync_and_habits).
CREATE TRIGGER "UserFile_sync" BEFORE INSERT OR UPDATE ON "UserFile" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
