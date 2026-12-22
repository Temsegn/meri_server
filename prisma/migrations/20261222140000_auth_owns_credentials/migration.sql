-- The auth module owns how an account proves who it is: PIN, password and wrong tries move out of "User".
-- Order matters: create, copy every existing credential, then drop the old columns. Nobody has to reset anything.

-- CreateTable
CREATE TABLE "Credential" (
    "userId" UUID NOT NULL,
    "pinHash" TEXT,
    "passwordHash" TEXT,
    "failedSignIns" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Credential_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CopyData
INSERT INTO "Credential" ("userId", "pinHash", "passwordHash", "failedSignIns")
SELECT "id", "pinHash", "passwordHash", "failedSignIns" FROM "User";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "failedSignIns",
DROP COLUMN "passwordHash",
DROP COLUMN "pinHash";
