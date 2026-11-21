-- Sprint 13: per-party/per-session signed QR + fallback credentials,
-- unique individual check-ins and auditable manager-only corrections.
CREATE TYPE "CheckInAction" AS ENUM ('CHECKED_IN', 'REVERSED');
CREATE TABLE "check_in_passes" (
  "id" UUID NOT NULL,
  "party_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "nonce" VARCHAR(22) NOT NULL,
  "qr_hash" CHAR(64) NOT NULL,
  "invitation_hash" CHAR(64) NOT NULL,
  "code_hash" CHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "check_in_passes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "check_in_passes_party_id_session_id_key" ON "check_in_passes"("party_id","session_id");
CREATE UNIQUE INDEX "check_in_passes_code_hash_key" ON "check_in_passes"("code_hash");
CREATE INDEX "check_in_passes_session_id_idx" ON "check_in_passes"("session_id");
ALTER TABLE "check_in_passes" ADD CONSTRAINT "check_in_passes_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_passes" ADD CONSTRAINT "check_in_passes_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "check_in_records" (
  "id" TEXT NOT NULL,
  "attendee_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "pass_id" UUID NOT NULL,
  "actor_id" TEXT NOT NULL,
  "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "check_in_records_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "check_in_records_attendee_id_session_id_key" ON "check_in_records"("attendee_id","session_id");
CREATE INDEX "check_in_records_session_id_checked_at_idx" ON "check_in_records"("session_id","checked_at");
ALTER TABLE "check_in_records" ADD CONSTRAINT "check_in_records_attendee_id_fkey"
  FOREIGN KEY ("attendee_id") REFERENCES "rsvp_attendees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_records" ADD CONSTRAINT "check_in_records_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_records" ADD CONSTRAINT "check_in_records_pass_id_fkey"
  FOREIGN KEY ("pass_id") REFERENCES "check_in_passes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_records" ADD CONSTRAINT "check_in_records_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "check_in_audits" (
  "id" TEXT NOT NULL,
  "pass_id" UUID NOT NULL,
  "attendee_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "actor_id" TEXT NOT NULL,
  "action" "CheckInAction" NOT NULL,
  "reason" VARCHAR(250),
  "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "check_in_audits_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "check_in_audits_pass_id_recorded_at_idx" ON "check_in_audits"("pass_id","recorded_at");
CREATE INDEX "check_in_audits_session_id_recorded_at_idx" ON "check_in_audits"("session_id","recorded_at");
ALTER TABLE "check_in_audits" ADD CONSTRAINT "check_in_audits_pass_id_fkey"
  FOREIGN KEY ("pass_id") REFERENCES "check_in_passes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "check_in_audits" ADD CONSTRAINT "check_in_audits_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
