-- Sprint 3: immutable invitation publication snapshots and event revision history.
-- Existing events remain valid; no destructive column alteration.
ALTER TABLE "events"
  ADD COLUMN "content_revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "design_version" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "invitation_designs" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "template_key" VARCHAR(32) NOT NULL DEFAULT 'botanical',
  "headline" VARCHAR(160) NOT NULL,
  "message" VARCHAR(1200) NOT NULL,
  "accent_color" CHAR(7) NOT NULL DEFAULT '#315c4a',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "invitation_designs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "invitation_designs_template_key_check" CHECK ("template_key" IN ('botanical', 'modern', 'evening')),
  CONSTRAINT "invitation_designs_accent_check" CHECK ("accent_color" ~ '^#[0-9a-fA-F]{6}$')
);
CREATE UNIQUE INDEX "invitation_designs_event_id_key" ON "invitation_designs"("event_id");
ALTER TABLE "invitation_designs" ADD CONSTRAINT "invitation_designs_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "design_publications" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "event_content_revision" INTEGER NOT NULL,
  "snapshot" JSONB NOT NULL,
  "published_by_id" TEXT NOT NULL,
  "published_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "design_publications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "design_publications_event_id_version_key" ON "design_publications"("event_id","version");
CREATE INDEX "design_publications_event_id_published_at_idx" ON "design_publications"("event_id","published_at");
ALTER TABLE "design_publications" ADD CONSTRAINT "design_publications_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "event_revisions" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "action" VARCHAR(80) NOT NULL,
  "actor_id" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "event_revisions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "event_revisions_event_id_revision_key" ON "event_revisions"("event_id","revision");
CREATE INDEX "event_revisions_event_id_created_at_idx" ON "event_revisions"("event_id","created_at");
ALTER TABLE "event_revisions" ADD CONSTRAINT "event_revisions_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
