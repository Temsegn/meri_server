-- Any Google account can be used for a check, so its email is known only after signing in. Channels keep their
-- handle and picture, as YouTube last gave them.
ALTER TABLE "YoutubeCheck" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "YoutubeChannel" ADD COLUMN "handle" TEXT, ADD COLUMN "imageUrl" TEXT, ADD COLUMN "detailsAt" TIMESTAMP(3);
