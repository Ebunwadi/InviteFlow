-- Sprint 6: append-only organiser correction receipts, separate from guest RSVP history.
CREATE TABLE "rsvp_corrections" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "request_id" UUID NOT NULL,
  "payload_hash" CHAR(64) NOT NULL,
  "actor_id" TEXT NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "revision" INTEGER NOT NULL,
  "previous" JSONB NOT NULL,
  "result" JSONB NOT NULL,
  "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rsvp_corrections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rsvp_corrections_party_id_request_id_key"
  ON "rsvp_corrections"("party_id", "request_id");
CREATE INDEX "rsvp_corrections_party_id_recorded_at_idx"
  ON "rsvp_corrections"("party_id", "recorded_at");
ALTER TABLE "rsvp_corrections" ADD CONSTRAINT "rsvp_corrections_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
