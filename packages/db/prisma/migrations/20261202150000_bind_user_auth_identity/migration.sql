-- Story CC-8.1: bind each app user to one Supabase Auth identity.
--
-- private.current_app_user_id() used to fall back to "the User row whose email matches the
-- JWT's verified email" (TODO(CC-0.11) in 20260420113000). Any identity holding a verified
-- address therefore resolved to whatever row carried that address, including a row another
-- identity owns. This migration replaces that lookup with an ownership invariant:
-- "User".auth_user_id names the one Auth identity that owns the row, and policies resolve the
-- current app user through the JWT subject bound to it.
--
-- The column is TEXT so a subject that is not a UUID never raises inside a policy.
-- A password-only session never resolves through the binding (Story 8.1 AC8).

ALTER TABLE public."User" ADD COLUMN "auth_user_id" TEXT;

CREATE UNIQUE INDEX "User_auth_user_id_key" ON public."User"("auth_user_id");

-- The binding now decides who a JWT is, so no client role may read or write it. Supabase grants
-- anon and authenticated default privileges on public tables, and "User" never had RLS: a client
-- holding the public anon key could have set auth_user_id on any row. Only the API (the table
-- owner) and SECURITY DEFINER functions touch "User".
REVOKE ALL ON TABLE public."User" FROM PUBLIC, anon, authenticated;
ALTER TABLE public."User" ENABLE ROW LEVEL SECURITY;

-- Existing members keep access: each row is linked to the Auth identity holding its address
-- when exactly one row and exactly one live, non-anonymous identity with a confirmed email share
-- the lowercased address. Ambiguous addresses stay unlinked, and the API claims a null link on
-- the owner's next verified sign-in. Databases without Supabase Auth (the CI RLS and
-- integration harnesses) have no auth.users table and skip the backfill.
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE $backfill$
      WITH confirmed AS (
        SELECT lower(u.email) AS address, min(u.id::text) AS auth_user_id
        FROM auth.users AS u
        WHERE u.email IS NOT NULL
          AND u.email_confirmed_at IS NOT NULL
          AND u.deleted_at IS NULL
          AND u.is_anonymous IS NOT TRUE
        GROUP BY lower(u.email)
        HAVING count(*) = 1
      ),
      single_rows AS (
        SELECT lower(app."email") AS address, min(app."id") AS user_id
        FROM public."User" AS app
        GROUP BY lower(app."email")
        HAVING count(*) = 1
      )
      UPDATE public."User" AS target
      SET "auth_user_id" = confirmed.auth_user_id
      FROM single_rows
      JOIN confirmed ON confirmed.address = single_rows.address
      WHERE target."id" = single_rows.user_id
        AND target."auth_user_id" IS NULL
    $backfill$;
  END IF;
END
$$;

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
        -- AC8: a session whose only proof is a password never resolves to a member (someone
        -- could have set that password before the owner confirmed the address). Identities the
        -- operators provision with a password carry provisioned_by, which only the service role
        -- can set. A token without amr is not issued by Supabase Auth to a member session.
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
  );
$$;
