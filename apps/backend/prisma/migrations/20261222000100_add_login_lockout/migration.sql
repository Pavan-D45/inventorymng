-- Login lockout (requirement NFR-03, design section 5.1): after 5 wrong
-- passwords in a row the login is locked for 15 minutes.
-- AlterTable
ALTER TABLE "users" ADD COLUMN     "failed_login_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locked_until" TIMESTAMPTZ(3);

-- Hand-written: the count can never be negative.
ALTER TABLE "users"
  ADD CONSTRAINT "users_failed_login_count_check"
    CHECK ("failed_login_count" >= 0);
