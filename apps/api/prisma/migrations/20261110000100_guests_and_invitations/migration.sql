-- Sprint 4: private guest groups and per-party invitation links.
CREATE TABLE "guest_parties" (
  "id" TEXT NOT NULL,
  "event_id" TEXT NOT NULL,
  "label" VARCHAR(160) NOT NULL,
  "contact_phone" VARCHAR(32),
  "contact_email" VARCHAR(320),
  "allowed_seats" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "guest_parties_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guest_parties_seats_check" CHECK ("allowed_seats" BETWEEN 1 AND 20)
);
CREATE INDEX "guest_parties_event_id_created_at_idx" ON "guest_parties"("event_id","created_at");
ALTER TABLE "guest_parties" ADD CONSTRAINT "guest_parties_event_id_fkey"
  FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "guests" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "full_name" VARCHAR(160) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "guests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "guests_party_id_idx" ON "guests"("party_id");
ALTER TABLE "guests" ADD CONSTRAINT "guests_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "session_eligibilities" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  CONSTRAINT "session_eligibilities_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "session_eligibilities_party_id_session_id_key" ON "session_eligibilities"("party_id","session_id");
CREATE INDEX "session_eligibilities_session_id_idx" ON "session_eligibilities"("session_id");
ALTER TABLE "session_eligibilities" ADD CONSTRAINT "session_eligibilities_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "session_eligibilities" ADD CONSTRAINT "session_eligibilities_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "event_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "invitations" (
  "id" TEXT NOT NULL,
  "party_id" TEXT NOT NULL,
  "publication_id" TEXT NOT NULL,
  "nonce" VARCHAR(43) NOT NULL,
  "token_hash" CHAR(64) NOT NULL,
  "revoked_at" TIMESTAMPTZ(6),
  "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "invitations_party_id_key" ON "invitations"("party_id");
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");
CREATE INDEX "invitations_publication_id_idx" ON "invitations"("publication_id");
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "guest_parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_publication_id_fkey"
  FOREIGN KEY ("publication_id") REFERENCES "design_publications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
