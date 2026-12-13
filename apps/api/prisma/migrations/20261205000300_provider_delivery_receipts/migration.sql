-- Store only non-sensitive provider IDs and trusted delivery outcomes.
-- The receipt may arrive before the queue has persisted providerId.
CREATE TYPE "EmailReceiptState" AS ENUM ('DELAYED', 'DELIVERED', 'FAILED', 'BOUNCED', 'COMPLAINED');
CREATE TABLE "email_provider_receipts" (
  "provider_id" VARCHAR(120) NOT NULL,
  "state" "EmailReceiptState" NOT NULL,
  "priority" INTEGER NOT NULL,
  "reported_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "email_provider_receipts_pkey" PRIMARY KEY ("provider_id")
);
CREATE INDEX "email_provider_receipts_reported_at_idx"
  ON "email_provider_receipts"("reported_at");
