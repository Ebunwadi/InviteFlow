-- Sprint 15: explicit, consent-checked reminder/update campaign queues.
CREATE TYPE "GuestCampaignKind" AS ENUM ('REMINDER', 'EVENT_UPDATE');
CREATE TYPE "GuestCampaignStatus" AS ENUM ('SCHEDULED', 'QUEUED', 'CANCELLED');

CREATE TABLE "guest_campaigns" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "created_by_id" TEXT NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "kind" "GuestCampaignKind" NOT NULL,
  "status" "GuestCampaignStatus" NOT NULL DEFAULT 'SCHEDULED',
  "send_at" TIMESTAMPTZ(6) NOT NULL,
  "session_starts_at" TIMESTAMPTZ(6) NOT NULL,
  "template_snapshot" JSONB NOT NULL,
  "queued_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "guest_campaigns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "guest_campaign_jobs" (
  "id" TEXT NOT NULL,
  "campaign_id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "preference_id" TEXT NOT NULL,
  "preference_version" INTEGER NOT NULL,
  "invitation_hash" CHAR(64) NOT NULL,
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
  CONSTRAINT "guest_campaign_jobs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "guest_campaigns_status_send_at_idx" ON "guest_campaigns"("status", "send_at");
CREATE INDEX "guest_campaigns_event_id_created_at_idx" ON "guest_campaigns"("event_id", "created_at");
CREATE UNIQUE INDEX "guest_campaign_jobs_campaign_id_party_id_key" ON "guest_campaign_jobs"("campaign_id", "party_id");
CREATE INDEX "guest_campaign_jobs_status_next_attempt_at_idx" ON "guest_campaign_jobs"("status", "next_attempt_at");

ALTER TABLE "guest_campaigns" ADD CONSTRAINT "guest_campaigns_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "guest_campaigns" ADD CONSTRAINT "guest_campaigns_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "guest_campaign_jobs" ADD CONSTRAINT "guest_campaign_jobs_campaign_id_fkey"
  FOREIGN KEY ("campaign_id") REFERENCES "guest_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "guest_campaign_jobs" ADD CONSTRAINT "guest_campaign_jobs_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "guest_campaign_jobs" ADD CONSTRAINT "guest_campaign_jobs_preference_id_fkey"
  FOREIGN KEY ("preference_id") REFERENCES "guest_notification_preferences"("id") ON DELETE CASCADE ON UPDATE CASCADE;
