-- Extend Sprint 10 templates to a selectable library per event and purpose.
-- Existing one-per-purpose templates become active, named "My template".
ALTER TABLE "event_email_templates"
  ADD COLUMN "name" VARCHAR(120) NOT NULL DEFAULT 'My template',
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE "event_email_templates" ALTER COLUMN "name" DROP DEFAULT;
ALTER TABLE "event_email_templates" ALTER COLUMN "is_active" SET DEFAULT FALSE;

DROP INDEX "event_email_templates_event_id_purpose_key";
CREATE UNIQUE INDEX "event_email_templates_event_id_purpose_name_key"
  ON "event_email_templates"("event_id", "purpose", "name");
CREATE INDEX "event_email_templates_event_id_purpose_is_active_idx"
  ON "event_email_templates"("event_id", "purpose", "is_active");
CREATE UNIQUE INDEX "event_email_templates_one_active_per_purpose_idx"
  ON "event_email_templates"("event_id", "purpose")
  WHERE "is_active" = TRUE;
