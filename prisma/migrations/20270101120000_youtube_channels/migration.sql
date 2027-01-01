-- Many YouTube channels to follow, each earning once, instead of the one in AppSettings (which moves here).
-- AppSettings keeps its two old columns so a server still running the previous version works during the deploy.
CREATE TABLE "YoutubeChannel" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "YoutubeChannel_pkey" PRIMARY KEY ("id")
);

INSERT INTO "YoutubeChannel" ("id", "name", "updatedAt")
SELECT "youtubeChannelId", COALESCE("youtubeChannelName", 'Meri'), CURRENT_TIMESTAMP FROM "AppSettings" WHERE "youtubeChannelId" IS NOT NULL;
