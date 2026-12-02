#!/usr/bin/env node
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
// Story CC-8.6: `npm run db:sweep-synthetic` deletes local `@synthetic.test` accounts with the
// rows, storage objects and Auth users they own. Dry run by default; `--apply` deletes.
// The rules live in scripts/lib/synthetic-account-sweep.mjs; this file only wires real clients.
//
// The npm script sets TEST_ENV=local. A shell with no DATABASE_URL gets the running local
// Supabase stack's database, and then that same stack's SUPABASE_URL and service role key,
// the resolution `db:seed` uses. A caller who sets DATABASE_URL names the stack, so storage
// credentials are never filled in from the default stack for it: they must be set too. A
// value already in the environment always wins, and the guard still refuses anything that is
// not loopback.
import pg from 'pg'
import { createClient } from '@supabase/supabase-js'
import {
  applyLocalE2eDatabaseUrl,
  applyLocalSupabaseStorageEnv,
} from './local-e2e-database.mjs'
import {
  originBoundFetch,
  pgConnectionConfig,
  runSweep,
} from './lib/synthetic-account-sweep.mjs'

/**
 * A storage adapter over supabase-js whose requests may only go to the validated origin and
 * never follow a redirect, so the service role key cannot leave the local stack.
 *
 * @param {string} supabaseUrl @param {string} serviceRoleKey
 */
function supabaseStorage(supabaseUrl, serviceRoleKey) {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: originBoundFetch(new URL(supabaseUrl).origin, fetch) },
  })
  return {
    remove: (bucket, paths) => client.storage.from(bucket).remove(paths),
  }
}

const env = { ...process.env }
const databaseResolved = applyLocalE2eDatabaseUrl(env)
if (databaseResolved)
  console.log('No DATABASE_URL set; using the local Supabase database.')
// `supabase status` describes the default stack only, so it fills storage credentials only
// for the default stack's database; and it is slow and pointless when storage is skipped.
if (databaseResolved && !process.argv.includes('--no-storage')) {
  const resolved = applyLocalSupabaseStorageEnv(env)
  if (resolved.applied)
    console.log(`Resolved ${resolved.keys.join(' and ')} from supabase status.`)
}

process.exitCode = await runSweep({
  argv: process.argv.slice(2),
  env,
  connect: async (databaseUrl) => {
    const client = new pg.Client(pgConnectionConfig(databaseUrl))
    await client.connect()
    return client
  },
  createStorage: supabaseStorage,
})
