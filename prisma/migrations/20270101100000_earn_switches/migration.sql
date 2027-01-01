-- Each way to earn, and withdrawing, can be turned off by a super admin. All stay on until then.
ALTER TABLE "AppSettings"
  ADD COLUMN "adsEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "youtubeEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "invitesEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "withdrawalsEnabled" BOOLEAN NOT NULL DEFAULT true;
