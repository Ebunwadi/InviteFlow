-- Sprint 10: editable, versioned event-scoped email templates.
-- No arbitrary HTML/CSS is accepted; the worker snapshots the structured
-- template before queueing invitation email, so later edits cannot change it.
CREATE TYPE "EmailTemplatePurpose" AS ENUM ('INVITATION', 'REMINDER', 'EVENT_UPDATE');
CREATE TYPE "EmailTemplateLayout" AS ENUM ('CLASSIC', 'MINIMAL', 'ELEGANT');

CREATE TABLE "event_email_templates" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "purpose" "EmailTemplatePurpose" NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "subject" VARCHAR(200) NOT NULL,
  "preheader" VARCHAR(200) NOT NULL,
  "headline" VARCHAR(160) NOT NULL,
  "message" VARCHAR(2500) NOT NULL,
  "button_text" VARCHAR(80) NOT NULL,
  "footer_text" VARCHAR(500) NOT NULL,
  "layout" "EmailTemplateLayout" NOT NULL DEFAULT 'CLASSIC',
  "accent_color" CHAR(7) NOT NULL,
  "background_color" CHAR(7) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "event_email_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "event_email_templates_event_id_purpose_key"
  ON "event_email_templates" ("event_id", "purpose");
CREATE INDEX "event_email_templates_event_id_updated_at_idx"
  ON "event_email_templates" ("event_id", "updated_at");
ALTER TABLE "event_email_templates"
  ADD CONSTRAINT "event_email_templates_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "email_deliveries" ADD COLUMN "template_snapshot" JSONB;
