-- Story CC-8.17: the foreign keys that kept an account from being deleted.
--
-- Prisma runs this file as one transaction. It holds ACCESS EXCLUSIVE on three busy tables, so it
-- only changes the catalog: the replacements are added NOT VALID and the next migration checks the
-- existing rows under lighter locks. A statement that cannot get its lock in 3 seconds fails the
-- migration, which changes nothing, instead of queueing every reader behind a long one.
SET LOCAL lock_timeout = '3s';

-- The audit trail stays unchanged after its account goes. The rows refuse UPDATE, so neither
-- SET NULL nor RESTRICT can serve them; the column stays and points to no account. The update,
-- delete and truncate triggers are untouched.
ALTER TABLE "AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_user_id_fkey";

-- A staff account can be deleted while the sponsorships it created or ended stay. The end-state
-- check loses its actor term: an ended link keeps its date and reason after the actor is gone.
ALTER TABLE "CommunityPostSponsorship"
  ALTER COLUMN "created_by_id" DROP NOT NULL,
  DROP CONSTRAINT "CommunityPostSponsorship_created_by_id_fkey",
  DROP CONSTRAINT "CommunityPostSponsorship_ended_by_id_fkey",
  DROP CONSTRAINT "CommunityPostSponsorship_end_state_check";
ALTER TABLE "CommunityPostSponsorship"
  ADD CONSTRAINT "CommunityPostSponsorship_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
  NOT VALID,
  ADD CONSTRAINT "CommunityPostSponsorship_ended_by_id_fkey"
  FOREIGN KEY ("ended_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
  NOT VALID,
  ADD CONSTRAINT "CommunityPostSponsorship_end_state_check"
  CHECK (
    ("ended_at" IS NULL AND "ended_by_id" IS NULL AND "end_reason" IS NULL)
    OR ("ended_at" IS NOT NULL AND "end_reason" IS NOT NULL)
  ) NOT VALID;
