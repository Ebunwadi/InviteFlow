-- Sprint 12: provision accounts without a usable password and queue the
-- role invitation email. All existing users remain active/unmodified.
ALTER TABLE "users" ADD COLUMN "invite_setup_pending" BOOLEAN NOT NULL DEFAULT false;
ALTER TYPE "EmailTemplatePurpose" ADD VALUE IF NOT EXISTS 'TEAM_INVITATION';

CREATE TABLE "team_invitation_email_jobs" (
  "id" TEXT NOT NULL,
  "member_id" TEXT NOT NULL,
  "invite_hash" CHAR(64) NOT NULL,
  "recipient" VARCHAR(320) NOT NULL,
  "template_snapshot" JSONB NOT NULL,
  "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_until" TIMESTAMPTZ(6),
  "provider_id" VARCHAR(120),
  "error_code" VARCHAR(120),
  "accepted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "team_invitation_email_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "team_invitation_email_jobs_member_id_invite_hash_key"
  ON "team_invitation_email_jobs"("member_id", "invite_hash");
CREATE INDEX "team_invitation_email_jobs_status_next_attempt_at_idx"
  ON "team_invitation_email_jobs"("status", "next_attempt_at");
ALTER TABLE "team_invitation_email_jobs"
  ADD CONSTRAINT "team_invitation_email_jobs_member_id_fkey"
  FOREIGN KEY ("member_id") REFERENCES "event_team_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
