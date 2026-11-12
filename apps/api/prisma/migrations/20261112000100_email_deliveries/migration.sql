-- Sprint 7 transactional email intent queue; an email is never sent inside an HTTP request.
CREATE TYPE "EmailDeliveryStatus" AS ENUM
 ('QUEUED','PROCESSING','PREVIEWED','ACCEPTED','FAILED','REVIEW','CANCELLED');

CREATE TABLE "email_deliveries" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "request_id" UUID NOT NULL,
  "requested_by_id" TEXT NOT NULL,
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
  CONSTRAINT "email_deliveries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "email_deliveries_party_id_request_id_key"
  ON "email_deliveries"("party_id","request_id");
CREATE INDEX "email_deliveries_status_next_attempt_at_idx"
  ON "email_deliveries"("status","next_attempt_at");
CREATE INDEX "email_deliveries_party_id_created_at_idx"
  ON "email_deliveries"("party_id","created_at");
ALTER TABLE "email_deliveries"
  ADD CONSTRAINT "email_deliveries_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
