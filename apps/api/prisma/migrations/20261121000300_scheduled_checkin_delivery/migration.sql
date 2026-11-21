-- Sprint 14: consent-bound, idempotent scheduled QR email queue.
ALTER TYPE "EmailTemplatePurpose" ADD VALUE IF NOT EXISTS 'CHECK_IN_PASS';

CREATE TABLE "check_in_delivery_jobs" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "pass_id" UUID NOT NULL,
  "preference_id" TEXT NOT NULL,
  "preference_version" INTEGER NOT NULL,
  "invitation_hash" CHAR(64) NOT NULL,
  "recipient" VARCHAR(320) NOT NULL,
  "template_snapshot" JSONB NOT NULL,
  "due_at" TIMESTAMPTZ(6) NOT NULL,
  "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_until" TIMESTAMPTZ(6),
  "provider_id" VARCHAR(120),
  "error_code" VARCHAR(120),
  "accepted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "check_in_delivery_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "check_in_delivery_jobs_party_id_session_id_key"
  ON "check_in_delivery_jobs"("party_id", "session_id");
CREATE INDEX "check_in_delivery_jobs_status_next_attempt_at_idx"
  ON "check_in_delivery_jobs"("status", "next_attempt_at");
CREATE INDEX "check_in_delivery_jobs_session_id_status_idx"
  ON "check_in_delivery_jobs"("session_id", "status");
ALTER TABLE "check_in_delivery_jobs" ADD CONSTRAINT "check_in_delivery_jobs_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_delivery_jobs" ADD CONSTRAINT "check_in_delivery_jobs_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_delivery_jobs" ADD CONSTRAINT "check_in_delivery_jobs_pass_id_fkey"
  FOREIGN KEY ("pass_id") REFERENCES "check_in_passes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_delivery_jobs" ADD CONSTRAINT "check_in_delivery_jobs_preference_id_fkey"
  FOREIGN KEY ("preference_id") REFERENCES "guest_notification_preferences"("id") ON DELETE CASCADE ON UPDATE CASCADE;
