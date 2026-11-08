-- Sprint 2: event ownership, lifecycle and multi-session ceremonies.
CREATE TYPE "EventType" AS ENUM ('WEDDING', 'BIRTHDAY', 'GRADUATION', 'CORPORATE', 'OTHER');
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE "events" (
  "id" TEXT NOT NULL,
  "owner_id" TEXT NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "slug" VARCHAR(190) NOT NULL,
  "description" VARCHAR(1000),
  "type" "EventType" NOT NULL DEFAULT 'OTHER',
  "status" "EventStatus" NOT NULL DEFAULT 'DRAFT',
  "timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
  "rsvp_deadline" TIMESTAMPTZ(6),
  "capacity" INTEGER,
  "published_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "events_capacity_check" CHECK ("capacity" IS NULL OR "capacity" > 0)
);
CREATE UNIQUE INDEX "events_slug_key" ON "events"("slug");
CREATE INDEX "events_owner_id_updated_at_idx" ON "events"("owner_id", "updated_at");
ALTER TABLE "events" ADD CONSTRAINT "events_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "event_sessions" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "title" VARCHAR(100) NOT NULL,
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6),
  "venue_name" VARCHAR(160),
  "venue_address" VARCHAR(400),
  "capacity" INTEGER,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "event_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "event_sessions_capacity_check" CHECK ("capacity" IS NULL OR "capacity" > 0),
  CONSTRAINT "event_sessions_time_check" CHECK ("ends_at" IS NULL OR "ends_at" > "starts_at")
);
CREATE INDEX "event_sessions_event_id_starts_at_idx" ON "event_sessions"("event_id", "starts_at");
ALTER TABLE "event_sessions" ADD CONSTRAINT "event_sessions_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
