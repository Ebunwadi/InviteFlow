-- Sprint 9: separate revocable, single-use account links from invitation tokens.
-- Existing users remain unverified until explicitly verified (no backfill).
CREATE TYPE "AccountActionPurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD');

CREATE TABLE "account_action_tokens" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "recipient" VARCHAR(320) NOT NULL,
  "purpose" "AccountActionPurpose" NOT NULL,
  "nonce" VARCHAR(43) NOT NULL,
  "token_hash" CHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "consumed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "account_action_tokens_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "account_action_tokens_token_hash_key" ON "account_action_tokens"("token_hash");
CREATE INDEX "account_action_tokens_user_id_purpose_created_at_idx" ON "account_action_tokens"("user_id","purpose","created_at");
CREATE INDEX "account_action_tokens_expires_at_idx" ON "account_action_tokens"("expires_at");
ALTER TABLE "account_action_tokens" ADD CONSTRAINT "account_action_tokens_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "account_email_jobs" (
  "id" TEXT NOT NULL,
  "token_id" TEXT NOT NULL,
  "recipient" VARCHAR(320) NOT NULL,
  "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_until" TIMESTAMPTZ(6),
  "provider_id" VARCHAR(120),
  "error_code" VARCHAR(120),
  "accepted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "account_email_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "account_email_jobs_token_id_key" ON "account_email_jobs"("token_id");
CREATE INDEX "account_email_jobs_status_next_attempt_at_idx" ON "account_email_jobs"("status","next_attempt_at");
ALTER TABLE "account_email_jobs" ADD CONSTRAINT "account_email_jobs_token_id_fkey"
  FOREIGN KEY ("token_id") REFERENCES "account_action_tokens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
