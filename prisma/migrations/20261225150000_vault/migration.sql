-- CreateTable
CREATE TABLE "Vault" (
    "userId" UUID NOT NULL,
    "iterations" INTEGER,
    "salt" TEXT,
    "iv" TEXT,
    "data" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Vault_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "Vault_userId_revision_idx" ON "Vault"("userId", "revision");


-- Every write takes the next shared sync revision (see "sync_touch" in 20261222200000_sync_and_habits).
CREATE TRIGGER "Vault_sync" BEFORE INSERT OR UPDATE ON "Vault" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
