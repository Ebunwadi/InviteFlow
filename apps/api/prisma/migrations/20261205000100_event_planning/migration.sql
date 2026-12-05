-- Sprint 18: session-scoped seating and event-scoped configurable RSVP questions.
CREATE TYPE "RsvpQuestionKind" AS ENUM ('TEXT', 'CHOICE');

CREATE TABLE "seating_tables" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "capacity" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seating_tables_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "seating_tables_session_id_name_key" ON "seating_tables"("session_id", "name");
CREATE INDEX "seating_tables_event_id_session_id_idx" ON "seating_tables"("event_id", "session_id");
ALTER TABLE "seating_tables" ADD CONSTRAINT "seating_tables_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seating_tables" ADD CONSTRAINT "seating_tables_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "seating_assignments" (
  "id" TEXT NOT NULL,
  "table_id" TEXT NOT NULL,
  "attendee_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seating_assignments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "seating_assignments_attendee_id_session_id_key"
  ON "seating_assignments"("attendee_id", "session_id");
CREATE INDEX "seating_assignments_table_id_idx" ON "seating_assignments"("table_id");
CREATE INDEX "seating_assignments_session_id_idx" ON "seating_assignments"("session_id");
ALTER TABLE "seating_assignments" ADD CONSTRAINT "seating_assignments_table_id_fkey"
  FOREIGN KEY ("table_id") REFERENCES "seating_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seating_assignments" ADD CONSTRAINT "seating_assignments_attendee_id_fkey"
  FOREIGN KEY ("attendee_id") REFERENCES "rsvp_attendees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "seating_assignments" ADD CONSTRAINT "seating_assignments_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "rsvp_questions" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "label" VARCHAR(160) NOT NULL,
  "kind" "RsvpQuestionKind" NOT NULL,
  "options" JSONB NOT NULL,
  "is_required" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "rsvp_questions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "rsvp_questions_event_id_position_idx" ON "rsvp_questions"("event_id", "position");
ALTER TABLE "rsvp_questions" ADD CONSTRAINT "rsvp_questions_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "rsvp_question_answers" (
  "id" TEXT NOT NULL,
  "rsvp_id" TEXT NOT NULL,
  "question_id" TEXT NOT NULL,
  "value" VARCHAR(500) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "rsvp_question_answers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "rsvp_question_answers_rsvp_id_question_id_key"
  ON "rsvp_question_answers"("rsvp_id", "question_id");
CREATE INDEX "rsvp_question_answers_question_id_idx" ON "rsvp_question_answers"("question_id");
ALTER TABLE "rsvp_question_answers" ADD CONSTRAINT "rsvp_question_answers_rsvp_id_fkey"
  FOREIGN KEY ("rsvp_id") REFERENCES "rsvps"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rsvp_question_answers" ADD CONSTRAINT "rsvp_question_answers_question_id_fkey"
  FOREIGN KEY ("question_id") REFERENCES "rsvp_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
