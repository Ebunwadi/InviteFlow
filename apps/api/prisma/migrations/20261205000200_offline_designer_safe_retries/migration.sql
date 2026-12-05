-- Sprint 20: immutable freeform invitation layout snapshots and safe Resend
-- recovery timestamps. Existing rows use legacy template layouts and are not
-- eligible for automatic ambiguous-send recovery without a recorded first try.
ALTER TABLE "invitation_designs" ADD COLUMN "layout" JSONB;
ALTER TABLE "email_deliveries" ADD COLUMN "first_attempt_at" TIMESTAMPTZ(6);
