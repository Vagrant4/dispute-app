-- Additive metadata only. Existing accounts intentionally remain unclassified.
ALTER TABLE "User" ADD COLUMN "signupIp" TEXT;
ALTER TABLE "User" ADD COLUMN "isPrelaunchRobot" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "User_isPrelaunchRobot_idx" ON "User"("isPrelaunchRobot");
