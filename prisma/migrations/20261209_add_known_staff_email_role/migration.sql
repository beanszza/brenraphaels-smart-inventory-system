-- Additive migration: store Portal email and role on KnownStaff for email notifications.

ALTER TABLE "KnownStaff"
  ADD COLUMN IF NOT EXISTS "Email" TEXT NOT NULL DEFAULT '';

ALTER TABLE "KnownStaff"
  ADD COLUMN IF NOT EXISTS "Role" TEXT;
