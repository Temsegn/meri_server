-- Daily email counter, so a flood of sign-up codes can't burn the mail provider's quota.
CREATE TABLE "MailDay" (
    "day" DATE NOT NULL,
    "sent" INTEGER NOT NULL,

    CONSTRAINT "MailDay_pkey" PRIMARY KEY ("day")
);
