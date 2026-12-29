import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import {
  localDatabaseUrl,
  localSupabaseApiUrl,
} from '../../scripts/lib/local-supabase-ports.mjs'
import { story68PublicBuildEnv } from '../../scripts/lib/story68-public-build-env.mjs'
import { REAL_SESSION_EMAIL } from '../../scripts/e2e-real-session/real-session-email.mjs'

export function loadFixture(directory) {
  const read = (name) =>
    JSON.parse(fs.readFileSync(path.join(directory, name + '.json'), 'utf8'))
  const manifest = read('resources')
  const env = read('owned-env')
  const database = new URL(localDatabaseUrl())
  database.pathname = '/' + manifest.database
  const account = read('fixtures').identities.find((row) => row.label === 'cc68-primary')
  if (
    manifest.owner !== 'cc68-impl' ||
    !/^tea_community_[a-f0-9]{32}$/.test(manifest.database) ||
    !manifest.createdDatabase ||
    manifest.cleanedAt ||
    env.DATABASE_URL !== database.href ||
    env.SUPABASE_URL !== localSupabaseApiUrl() ||
    !account ||
    account.pending ||
    !REAL_SESSION_EMAIL.test(account.email) ||
    !manifest.createdIdentities.some(
      (row) =>
        row.authUserId === account.authUserId &&
        row.appUserId === account.appUserId &&
        row.email === account.email
    ) ||
    JSON.stringify(read('public-build-env')) !==
      JSON.stringify(story68PublicBuildEnv(env.SUPABASE_ANON_KEY))
  ) {
    throw new Error('invalid_local_fixture')
  }

  async function query(url, sql, args = []) {
    const db = new pg.Client({
      connectionString: url,
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
    })
    await db.connect()
    try {
      return (await db.query(sql, args)).rows
    } finally {
      await db.end()
    }
  }
  const owned = (sql, args) => query(database.href, sql, args)

  return {
    async seedShoes() {
      const rows = await owned(
        `UPDATE "GarmentItem" SET category='shoes'
        WHERE id=(SELECT id FROM "GarmentItem" WHERE user_id=$1 AND category='accessory'
          AND material='cotton' AND upload_status='ready' ORDER BY id LIMIT 1) RETURNING id`,
        [account.appUserId]
      )
      if (rows.length !== 1) throw new Error('missing_garment')
      return rows[0].id
    },
    async installPersistCottonFault() {
      await owned(`
        CREATE OR REPLACE FUNCTION mw_fault_persist_cotton() RETURNS trigger AS $$
        BEGIN
          IF NEW.category = 'shoes' THEN
            NEW.material := 'cotton';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER mw_fault_persist_cotton_trg
        BEFORE UPDATE ON "GarmentItem"
        FOR EACH ROW EXECUTE FUNCTION mw_fault_persist_cotton();
      `)
    },
    async material(id, expected) {
      const rows = await owned(
        'SELECT id, material FROM "GarmentItem" WHERE user_id=$1 AND category=$2',
        [account.appUserId, 'shoes']
      )
      if (rows.length !== 1 || rows[0].id !== id || rows[0].material !== expected)
        throw new Error('material_mismatch')
    },
    async session(since) {
      const rows = await query(
        localDatabaseUrl(),
        `SELECT s.created_at FROM auth.sessions s
        JOIN auth.users u ON u.id=s.user_id WHERE u.id=$1 AND u.email=$2
        AND u.raw_app_meta_data->>'app_user_id'=$3`,
        [account.authUserId, account.email, account.appUserId]
      )
      if (!since) {
        if (rows.length) throw new Error('stale_session')
        return
      }
      const seen = read('auth-observations').filter(
        (row) => row.at >= since && row.status === 200
      )
      if (
        rows.length !== 1 ||
        rows[0].created_at.getTime() < since ||
        !seen.some(
          (row) => row.path === '/auth/v1/otp' && row.mode === 'owned-admin-generateLink'
        ) ||
        !seen.some(
          (row) => row.path === '/auth/v1/verify' && row.mode === 'real-local-auth'
        )
      )
        throw new Error('identity_unproven')
    },
    async verifyCleanup() {
      const leaks = await query(
        localDatabaseUrl(),
        `SELECT 1 FROM pg_database WHERE datname=$1
        UNION ALL SELECT 1 FROM auth.users WHERE id=ANY($2::uuid[])
        UNION ALL SELECT 1 FROM storage.objects WHERE name=ANY($3::text[])`,
        [
          manifest.database,
          manifest.createdIdentities.map((row) => row.authUserId),
          manifest.storageObjects.map((row) => row.objectPath),
        ]
      )
      if (leaks.length || !read('resources').cleanedAt) throw new Error('fixture_leak')
    },
  }
}
