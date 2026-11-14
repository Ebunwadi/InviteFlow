-- Configurable guest consent/thank-you and account verification/recovery emails.
ALTER TYPE "EmailTemplatePurpose" ADD VALUE IF NOT EXISTS 'GUEST_CONFIRMATION';
ALTER TYPE "EmailTemplatePurpose" ADD VALUE IF NOT EXISTS 'GUEST_WELCOME';

ALTER TABLE "account_email_jobs" ADD COLUMN "template_snapshot" JSONB;
ALTER TABLE "guest_notification_email_jobs" ADD COLUMN "template_snapshot" JSONB;

CREATE TABLE "account_email_templates" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "purpose" "AccountActionPurpose" NOT NULL,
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
  CONSTRAINT "account_email_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "account_email_templates_user_id_purpose_key" ON "account_email_templates"("user_id", "purpose");
ALTER TABLE "account_email_templates"
  ADD CONSTRAINT "account_email_templates_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
