-- Sprint 16: verified, channel-specific phone consent and durable pass jobs.
CREATE TYPE "PhoneConsentStatus" AS ENUM ('PENDING','ACTIVE','UNSUBSCRIBED');
CREATE TYPE "PhonePassChannel" AS ENUM ('SMS','WHATSAPP');

CREATE TABLE "guest_phone_preferences" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "phone" VARCHAR(16) NOT NULL,
  "status" "PhoneConsentStatus" NOT NULL DEFAULT 'PENDING',
  "sms_enabled" BOOLEAN NOT NULL DEFAULT false,
  "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "verified_at" TIMESTAMPTZ(6),
  "verify_expires_at" TIMESTAMPTZ(6) NOT NULL,
  "verification_attempts" INTEGER NOT NULL DEFAULT 0,
  "last_requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "daily_window_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "daily_requests" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "guest_phone_preferences_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "guest_phone_preferences_party_id_key"
  ON "guest_phone_preferences"("party_id");
CREATE INDEX "guest_phone_preferences_status_verified_at_idx"
  ON "guest_phone_preferences"("status","verified_at");
ALTER TABLE "guest_phone_preferences" ADD CONSTRAINT "guest_phone_preferences_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "phone_pass_delivery_jobs" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "pass_id" UUID NOT NULL,
  "preference_id" TEXT NOT NULL,
  "preference_version" INTEGER NOT NULL,
  "invitation_hash" CHAR(64) NOT NULL,
  "recipient" VARCHAR(16) NOT NULL,
  "channel" "PhonePassChannel" NOT NULL,
  "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_until" TIMESTAMPTZ(6),
  "provider_id" VARCHAR(120),
  "error_code" VARCHAR(120),
  "accepted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "phone_pass_delivery_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "phone_pass_delivery_jobs_party_id_session_id_channel_key"
  ON "phone_pass_delivery_jobs"("party_id","session_id","channel");
CREATE INDEX "phone_pass_delivery_jobs_status_next_attempt_at_idx"
  ON "phone_pass_delivery_jobs"("status","next_attempt_at");
CREATE INDEX "phone_pass_delivery_jobs_session_id_channel_idx"
  ON "phone_pass_delivery_jobs"("session_id","channel");
ALTER TABLE "phone_pass_delivery_jobs" ADD CONSTRAINT "phone_pass_delivery_jobs_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "phone_pass_delivery_jobs" ADD CONSTRAINT "phone_pass_delivery_jobs_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "phone_pass_delivery_jobs" ADD CONSTRAINT "phone_pass_delivery_jobs_pass_id_fkey"
  FOREIGN KEY ("pass_id") REFERENCES "check_in_passes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "phone_pass_delivery_jobs" ADD CONSTRAINT "phone_pass_delivery_jobs_preference_id_fkey"
  FOREIGN KEY ("preference_id") REFERENCES "guest_phone_preferences"("id") ON DELETE CASCADE ON UPDATE CASCADE;
