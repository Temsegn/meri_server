-- CreateEnum
CREATE TYPE "MealSlot" AS ENUM ('breakfast', 'lunch', 'dinner', 'snack', 'drink');

-- CreateTable
CREATE TABLE "Food" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "calories" INTEGER,
    "protein" INTEGER,
    "carbs" INTEGER,
    "fat" INTEGER,
    "prepMinutes" INTEGER,
    "slots" "MealSlot"[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Food_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlannedMeal" (
    "userId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "slot" "MealSlot" NOT NULL,
    "foodId" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "eaten" BOOLEAN NOT NULL,
    "reminder" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "PlannedMeal_pkey" PRIMARY KEY ("userId","date","slot")
);

-- CreateTable
CREATE TABLE "FoodFavorites" (
    "userId" UUID NOT NULL,
    "foodIds" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "FoodFavorites_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "Food_userId_revision_idx" ON "Food"("userId", "revision");

-- CreateIndex
CREATE INDEX "PlannedMeal_userId_revision_idx" ON "PlannedMeal"("userId", "revision");

-- CreateIndex
CREATE INDEX "FoodFavorites_userId_revision_idx" ON "FoodFavorites"("userId", "revision");


-- Every write takes the next shared sync revision (see "sync_touch" in 20261222200000_sync_and_habits).
CREATE TRIGGER "Food_sync" BEFORE INSERT OR UPDATE ON "Food" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "PlannedMeal_sync" BEFORE INSERT OR UPDATE ON "PlannedMeal" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
CREATE TRIGGER "FoodFavorites_sync" BEFORE INSERT OR UPDATE ON "FoodFavorites" FOR EACH ROW EXECUTE FUNCTION "sync_touch"();
