-- Sprint 2 follow-up: preserve a meaningful label for OTHER celebration types.
-- Nullable to remain compatible with any draft events created before this feature.
ALTER TABLE "events" ADD COLUMN "custom_type" VARCHAR(100);
