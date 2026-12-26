-- Story CC-8.17: member account deletion.
--
-- One request row per deletion. It outlives the account, so the member id is nulled when the
-- "User" row goes, and the worker clears the Supabase identity in the same transaction.
CREATE TYPE "AccountDeletionStep" AS ENUM ('identity', 'billing', 'content', 'storage', 'account', 'done');
CREATE TYPE "AccountDeletionState" AS ENUM ('in_progress', 'held', 'complete');

CREATE TABLE "AccountDeletionRequest" (
  "id" TEXT NOT NULL,
  "reference" UUID NOT NULL,
  "user_id" TEXT,
  "auth_user_id" TEXT,
  "step" "AccountDeletionStep" NOT NULL DEFAULT 'identity',
  "state" "AccountDeletionState" NOT NULL DEFAULT 'in_progress',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL,
  "last_error_class" TEXT,
  "requested_at" TIMESTAMP(3) NOT NULL,
  "complete_by" TIMESTAMP(3) NOT NULL,
  "completed_at" TIMESTAMP(3),

  CONSTRAINT "AccountDeletionRequest_pkey" PRIMARY KEY ("id"),
  -- A finished request names nobody, and only a finished one has a completion date.
  CONSTRAINT "AccountDeletionRequest_completion_check"
    CHECK (
      ("state" = 'complete' AND "step" = 'done' AND "completed_at" IS NOT NULL
        AND "user_id" IS NULL AND "auth_user_id" IS NULL)
      OR ("state" <> 'complete' AND "step" <> 'done' AND "completed_at" IS NULL)
    )
);

CREATE UNIQUE INDEX "AccountDeletionRequest_reference_key" ON "AccountDeletionRequest"("reference");
CREATE UNIQUE INDEX "AccountDeletionRequest_user_id_key" ON "AccountDeletionRequest"("user_id");
CREATE UNIQUE INDEX "AccountDeletionRequest_auth_user_id_key" ON "AccountDeletionRequest"("auth_user_id");
CREATE INDEX "AccountDeletionRequest_completed_at_next_attempt_at_idx"
  ON "AccountDeletionRequest"("completed_at", "next_attempt_at");

ALTER TABLE "AccountDeletionRequest"
  ADD CONSTRAINT "AccountDeletionRequest_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- API and worker only: RLS on with zero policies, and no client role grants.
ALTER TABLE "AccountDeletionRequest" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "AccountDeletionRequest" FROM PUBLIC, anon, authenticated;

-- The audit trail stays unchanged after its account goes. The rows refuse UPDATE, so neither
-- SET NULL nor RESTRICT can serve them; the column stays and points to no account. The update,
-- delete and truncate triggers are untouched.
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_user_id_fkey";

-- A staff account can be deleted while the sponsorships it created or ended stay. The end-state
-- check loses its actor term: an ended link keeps its date and reason after the actor is gone.
ALTER TABLE "CommunityPostSponsorship" ALTER COLUMN "created_by_id" DROP NOT NULL;
ALTER TABLE "CommunityPostSponsorship"
  DROP CONSTRAINT "CommunityPostSponsorship_created_by_id_fkey",
  DROP CONSTRAINT "CommunityPostSponsorship_ended_by_id_fkey",
  DROP CONSTRAINT "CommunityPostSponsorship_end_state_check";
ALTER TABLE "CommunityPostSponsorship"
  ADD CONSTRAINT "CommunityPostSponsorship_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "CommunityPostSponsorship_ended_by_id_fkey"
  FOREIGN KEY ("ended_by_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "CommunityPostSponsorship_end_state_check"
  CHECK (
    ("ended_at" IS NULL AND "ended_by_id" IS NULL AND "end_reason" IS NULL)
    OR ("ended_at" IS NOT NULL AND "end_reason" IS NOT NULL)
  );
