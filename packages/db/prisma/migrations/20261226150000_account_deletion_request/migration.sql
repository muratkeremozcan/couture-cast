-- Story CC-8.17: member account deletion.
--
-- One request row per deletion. It outlives the account, so the member id is nulled when the
-- "User" row goes, and the worker clears the Supabase identity in the same transaction.
--
-- Prisma runs this file as one transaction. The foreign key needs a lock that waits for every open
-- write to "User" and holds up the next ones, so after 3 seconds the migration fails and changes
-- nothing.
SET LOCAL lock_timeout = '3s';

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
  "mention_scan" JSONB,

  CONSTRAINT "AccountDeletionRequest_pkey" PRIMARY KEY ("id"),
  -- A finished request names nobody, and only a finished one has a completion date.
  CONSTRAINT "AccountDeletionRequest_completion_check"
    CHECK (
      ("state" = 'complete' AND "step" = 'done' AND "completed_at" IS NOT NULL
        AND "user_id" IS NULL AND "auth_user_id" IS NULL AND "mention_scan" IS NULL)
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

-- A finished request forgets the identity, and an access token outlives it. The identity stays
-- here, tied to no account and no request, until no token it signed can still be valid.
CREATE TABLE "RevokedAuthIdentity" (
  "auth_user_id" TEXT NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "RevokedAuthIdentity_pkey" PRIMARY KEY ("auth_user_id")
);
CREATE INDEX "RevokedAuthIdentity_expires_at_idx" ON "RevokedAuthIdentity"("expires_at");
ALTER TABLE "RevokedAuthIdentity" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "RevokedAuthIdentity" FROM PUBLIC, anon, authenticated;

-- A Supabase session outlives its account until Supabase deletes the identity, and a staff token
-- carries its role and account id in the token itself. The policies ask both tables above before
-- they trust either claim.
-- OR REPLACE because a reset drops "public" and leaves "private".
CREATE OR REPLACE FUNCTION private.identity_deleted()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public."AccountDeletionRequest"
    WHERE "auth_user_id" = NULLIF(auth.jwt() ->> 'sub', '')
  ) OR EXISTS (
    SELECT 1
    FROM public."RevokedAuthIdentity"
    WHERE "auth_user_id" = NULLIF(auth.jwt() ->> 'sub', '')
  );
$$;
REVOKE ALL ON FUNCTION private.identity_deleted() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.is_admin_actor()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT COALESCE(
    private.current_app_role() IN ('admin', 'moderator') AND NOT private.identity_deleted(),
    FALSE
  );
$$;

-- The body is 20261202150000's; only the WHERE of the outer SELECT is new.
CREATE OR REPLACE FUNCTION private.current_app_user_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT COALESCE(
    NULLIF(auth.jwt() ->> 'app_user_id', ''),
    NULLIF(auth.jwt() -> 'app_metadata' ->> 'app_user_id', ''),
    (
      SELECT "id"
      FROM public."User"
      WHERE "auth_user_id" = NULLIF(auth.jwt() ->> 'sub', '')
        AND (
          jsonb_typeof(auth.jwt() -> 'amr') IS DISTINCT FROM 'array'
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(auth.jwt() -> 'amr') AS method
            WHERE method ->> 'method' IS DISTINCT FROM 'password'
          )
          OR auth.jwt() -> 'app_metadata' ->> 'provisioned_by' = 'couturecast-ops'
        )
    ),
    NULLIF(auth.jwt() ->> 'sub', '')
  )
  WHERE NOT private.identity_deleted();
$$;

-- A payment event stays, without its member, after the account goes. The two references to the
-- member's Stripe subscription would still point at them, so they go in the same update that clears
-- the member, the foreign key's own SET NULL included. Everything else stays append-only.
CREATE OR REPLACE FUNCTION private.block_billing_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW."provider" IS DISTINCT FROM OLD."provider"
     OR NEW."external_event_id" IS DISTINCT FROM OLD."external_event_id"
     OR NEW."event_type" IS DISTINCT FROM OLD."event_type"
     OR NEW."store" IS DISTINCT FROM OLD."store"
     OR NEW."product_id" IS DISTINCT FROM OLD."product_id"
     OR NEW."payload" IS DISTINCT FROM OLD."payload"
     OR NEW."occurred_at" IS DISTINCT FROM OLD."occurred_at"
     OR NEW."received_at" IS DISTINCT FROM OLD."received_at"
     OR (NEW."user_id" IS DISTINCT FROM OLD."user_id" AND NEW."user_id" IS NOT NULL)
  THEN
    RAISE EXCEPTION 'BillingEvent rows are append-only; % of financial columns is not allowed', TG_OP
      USING ERRCODE = '42501';
  END IF;
  IF OLD."user_id" IS NOT NULL AND NEW."user_id" IS NULL
     AND jsonb_typeof(NEW."payload") = 'object'
  THEN
    NEW."payload" := NEW."payload" - 'fetchToken' - 'stripeSubscriptionId';
  END IF;
  RETURN NEW;
END;
$$;
