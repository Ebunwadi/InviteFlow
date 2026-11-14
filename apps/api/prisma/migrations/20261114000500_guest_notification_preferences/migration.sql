-- Sprint 11: explicit double opt-in and revocable event notification consent.
CREATE TYPE "GuestNotificationStatus" AS ENUM ('PENDING', 'ACTIVE', 'UNSUBSCRIBED');
CREATE TYPE "GuestNotificationEmailKind" AS ENUM ('CONFIRM', 'WELCOME');

CREATE TABLE "guest_notification_preferences" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "email" VARCHAR(320) NOT NULL,
  "status" "GuestNotificationStatus" NOT NULL DEFAULT 'PENDING',
  "reminders_enabled" BOOLEAN NOT NULL DEFAULT false,
  "updates_enabled" BOOLEAN NOT NULL DEFAULT false,
  "nonce" VARCHAR(43) NOT NULL,
  "verification_token_hash" CHAR(64) NOT NULL,
  "unsubscribe_token_hash" CHAR(64) NOT NULL,
  "verify_expires_at" TIMESTAMPTZ(6) NOT NULL,
  "last_requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 1,
  "verified_at" TIMESTAMPTZ(6),
  "unsubscribed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "guest_notification_preferences_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "guest_notification_preferences_party_id_key"
  ON "guest_notification_preferences"("party_id");
CREATE INDEX "guest_notification_preferences_status_verified_at_idx"
  ON "guest_notification_preferences"("status", "verified_at");
ALTER TABLE "guest_notification_preferences"
  ADD CONSTRAINT "guest_notification_preferences_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "guest_notification_email_jobs" (
  "id" TEXT NOT NULL,
  "preference_id" TEXT NOT NULL,
  "preference_version" INTEGER NOT NULL,
  "kind" "GuestNotificationEmailKind" NOT NULL,
  "recipient" VARCHAR(320) NOT NULL,
  "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_until" TIMESTAMPTZ(6),
  "provider_id" VARCHAR(120),
  "error_code" VARCHAR(120),
  "accepted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "guest_notification_email_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "guest_notification_email_jobs_preference_id_preference_version_kind_key"
  ON "guest_notification_email_jobs"("preference_id","preference_version","kind");
CREATE INDEX "guest_notification_email_jobs_status_next_attempt_at_idx"
  ON "guest_notification_email_jobs"("status","next_attempt_at");
ALTER TABLE "guest_notification_email_jobs"
  ADD CONSTRAINT "guest_notification_email_jobs_preference_id_fkey"
  FOREIGN KEY ("preference_id") REFERENCES "guest_notification_preferences"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
