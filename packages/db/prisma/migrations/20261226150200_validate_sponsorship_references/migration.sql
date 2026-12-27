-- Story CC-8.17: checks the existing sponsorship rows against the constraints the migration before
-- this one replaced. VALIDATE lets reads and writes of both tables go on. Every row passes: the old
-- constraints were validated and imply these.
SET LOCAL lock_timeout = '3s';

ALTER TABLE "CommunityPostSponsorship"
  VALIDATE CONSTRAINT "CommunityPostSponsorship_created_by_id_fkey";
ALTER TABLE "CommunityPostSponsorship"
  VALIDATE CONSTRAINT "CommunityPostSponsorship_ended_by_id_fkey";
ALTER TABLE "CommunityPostSponsorship"
  VALIDATE CONSTRAINT "CommunityPostSponsorship_end_state_check";
