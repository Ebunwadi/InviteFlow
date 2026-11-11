-- Sprint 5 RSVP engine: single party response, named/plus-one attendance,
-- per-session seats, and append-only idempotency receipts.
CREATE TYPE "RSVPStatus" AS ENUM ('ATTENDING', 'DECLINED');
CREATE TABLE "rsvps" (
 "id" TEXT NOT NULL,
 "party_id" TEXT NOT NULL,
 "status" "RSVPStatus" NOT NULL,
 "revision" INTEGER NOT NULL DEFAULT 1,
 "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMPTZ(6) NOT NULL,
 CONSTRAINT "rsvps_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rsvps_party_id_key" ON "rsvps"("party_id");
ALTER TABLE "rsvps" ADD CONSTRAINT "rsvps_party_id_fkey" FOREIGN KEY ("party_id")
 REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "rsvp_attendees" (
 "id" TEXT NOT NULL,
 "rsvp_id" TEXT NOT NULL,
 "guest_id" TEXT,
 "full_name" VARCHAR(160) NOT NULL,
 "is_plus_one" BOOLEAN NOT NULL DEFAULT false,
 CONSTRAINT "rsvp_attendees_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rsvp_attendees_rsvp_id_guest_id_key" ON "rsvp_attendees"("rsvp_id","guest_id");
CREATE INDEX "rsvp_attendees_rsvp_id_idx" ON "rsvp_attendees"("rsvp_id");
ALTER TABLE "rsvp_attendees" ADD CONSTRAINT "rsvp_attendees_rsvp_id_fkey" FOREIGN KEY ("rsvp_id")
 REFERENCES "rsvps"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rsvp_attendees" ADD CONSTRAINT "rsvp_attendees_guest_id_fkey" FOREIGN KEY ("guest_id")
 REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "rsvp_session_attendance" (
 "id" TEXT NOT NULL,
 "attendee_id" TEXT NOT NULL,
 "session_id" TEXT NOT NULL,
 CONSTRAINT "rsvp_session_attendance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rsvp_session_attendance_attendee_id_session_id_key" ON "rsvp_session_attendance"("attendee_id","session_id");
CREATE INDEX "rsvp_session_attendance_session_id_idx" ON "rsvp_session_attendance"("session_id");
ALTER TABLE "rsvp_session_attendance" ADD CONSTRAINT "rsvp_session_attendance_attendee_id_fkey" FOREIGN KEY ("attendee_id")
 REFERENCES "rsvp_attendees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rsvp_session_attendance" ADD CONSTRAINT "rsvp_session_attendance_session_id_fkey" FOREIGN KEY ("session_id")
 REFERENCES "event_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "rsvp_history" (
 "id" TEXT NOT NULL,
 "party_id" TEXT NOT NULL,
 "submission_key" UUID NOT NULL,
 "payload_hash" CHAR(64) NOT NULL,
 "revision" INTEGER NOT NULL,
 "result" JSONB NOT NULL,
 "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "rsvp_history_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rsvp_history_party_id_submission_key_key" ON "rsvp_history"("party_id","submission_key");
CREATE INDEX "rsvp_history_party_id_recorded_at_idx" ON "rsvp_history"("party_id","recorded_at");
ALTER TABLE "rsvp_history" ADD CONSTRAINT "rsvp_history_party_id_fkey" FOREIGN KEY ("party_id")
 REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
