-- Sprint 12: explicit, revocable roles scoped to a single event.
-- No existing organiser, guest, invitation or RSVP records are rewritten.
CREATE TYPE "EventTeamRole" AS ENUM ('CO_ORGANISER', 'SUPERVISOR');
CREATE TYPE "EventTeamStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED');

CREATE TABLE "event_team_members" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "invited_by_id" TEXT NOT NULL,
  "role" "EventTeamRole" NOT NULL,
  "status" "EventTeamStatus" NOT NULL DEFAULT 'PENDING',
  "invite_nonce" VARCHAR(43) NOT NULL,
  "invite_hash" CHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "accepted_at" TIMESTAMPTZ(6),
  "revoked_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "event_team_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "event_team_members_event_id_user_id_key"
  ON "event_team_members"("event_id", "user_id");
CREATE INDEX "event_team_members_user_id_status_idx"
  ON "event_team_members"("user_id", "status");
CREATE INDEX "event_team_members_event_id_status_role_idx"
  ON "event_team_members"("event_id", "status", "role");
ALTER TABLE "event_team_members" ADD CONSTRAINT "event_team_members_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event_team_members" ADD CONSTRAINT "event_team_members_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "event_team_members" ADD CONSTRAINT "event_team_members_invited_by_id_fkey"
  FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
