-- Sprint 17: real Twilio delivery receipts and cross-event STOP suppression.
CREATE TYPE "PhoneDeliveryReceiptStatus" AS ENUM
  ('ACCEPTED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'UNDELIVERED');

ALTER TABLE "phone_pass_delivery_jobs"
  ADD COLUMN "delivery_state" "PhoneDeliveryReceiptStatus",
  ADD COLUMN "delivery_updated_at" TIMESTAMPTZ(6),
  ADD COLUMN "delivery_error_code" VARCHAR(10);

CREATE INDEX "phone_pass_delivery_jobs_provider_id_idx"
  ON "phone_pass_delivery_jobs"("provider_id");

CREATE TABLE "phone_channel_suppressions" (
  "id" TEXT NOT NULL,
  "phone" VARCHAR(16) NOT NULL,
  "channel" "PhonePassChannel" NOT NULL,
  "opted_out_at" TIMESTAMPTZ(6) NOT NULL,
  "cleared_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "phone_channel_suppressions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "phone_channel_suppressions_phone_channel_key"
  ON "phone_channel_suppressions"("phone", "channel");
CREATE INDEX "phone_channel_suppressions_channel_cleared_at_idx"
  ON "phone_channel_suppressions"("channel", "cleared_at");


-- Commit every inbound STOP/START event SID atomically with its effect.
CREATE TABLE "twilio_inbound_events" (
  "message_sid" VARCHAR(34) NOT NULL,
  "channel" "PhonePassChannel" NOT NULL,
  "command" VARCHAR(5) NOT NULL,
  "processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "twilio_inbound_events_pkey" PRIMARY KEY ("message_sid")
);
