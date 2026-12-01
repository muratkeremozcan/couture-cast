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

ALTER TABLE public."User" ADD COLUMN "auth_user_id" TEXT;

CREATE UNIQUE INDEX "User_auth_user_id_key" ON public."User"("auth_user_id");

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
    ),
    NULLIF(auth.jwt() ->> 'sub', '')
  );
$$;
