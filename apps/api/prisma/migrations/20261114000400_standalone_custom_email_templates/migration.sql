-- Add an independent template category that organisers can create freely.
-- It is NOT a new automated sending workflow; invitations remain unchanged.
-- Existing event templates and pending email snapshots remain untouched.
ALTER TYPE "EmailTemplatePurpose" ADD VALUE IF NOT EXISTS 'CUSTOM';
