#!/usr/bin/env node
/**
 * Gives the preview E2E run the Supabase keys of the API preview it tests.
 *
 * Specs that need a new member create a confirmed Auth user on the Supabase project the API
 * verifies against (playwright/support/helpers/verified-signup.ts). The API project's preview
 * variables on Vercel name that project, so the run reads them there, with the VERCEL_TOKEN it
 * already holds, and keeps no second copy in GitHub. Each value is masked, then appended to
 * GITHUB_ENV for the later steps of the job. Nothing else prints one.
 */
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { vercelClient } from '../vercel-preview-deploy.mjs'

const PREVIEW_SUPABASE_NAMES = [
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
]

/**
 * The variable a preview of `branch` reads for `key`, as configIdentity selects them: the
 * preview target, and no branch or this one. The branch's own wins over the general one.
 * @param {Array<Record<string, any>>} envs @param {string} key @param {string} branch
 */
function previewVariable(envs, key, branch) {
  const applying = envs.filter(
    (env) =>
      env.key === key &&
      // Vercel gives a variable's target as a list or as one string.
      [env.target ?? []].flat().includes('preview') &&
      (!env.gitBranch || env.gitBranch === branch)
  )
  return applying.find((env) => env.gitBranch) ?? applying[0]
}

/**
 * The CI step. GIT_REF is the deployment's branch.
 * @param {NodeJS.ProcessEnv} env
 * @param {{ fetchImpl?: typeof fetch, now?: () => number, log?: (m: string) => void }} [options]
 */
export async function run(env, options = {}) {
  const { fetchImpl = fetch, now = () => Date.now(), log = console.log } = options
  const required = (name) => {
    const value = env[name]?.trim()
    if (!value) throw new Error(`${name} is required`)
    return value
  }
  const token = required('VERCEL_TOKEN')
  const teamSlug = required('VERCEL_TEAM_SLUG')
  const slug = required('VERCEL_API_PROJECT_SLUG')
  const githubEnv = required('GITHUB_ENV')
  const branch = env.GIT_REF?.trim() ?? ''
  const api = vercelClient(token, fetchImpl, now() + 2 * 60_000, now)
  const team = await api('GET', `/v2/teams/${teamSlug}`)
  const scope = new URLSearchParams({ teamId: team.id })
  const project = await api('GET', `/v9/projects/${slug}?${scope}`)
  const { envs = [] } = await api('GET', `/v9/projects/${project.id}/env?${scope}`)

  const exported = []
  for (const key of PREVIEW_SUPABASE_NAMES) {
    const variable = previewVariable(envs, key, branch)
    if (!variable) throw new Error(`${slug} has no preview variable ${key}`)
    const name = `${slug} preview ${key}`
    const answer = await api(
      'GET',
      `/v1/projects/${project.id}/env/${variable.id}?${scope}`
    ).catch((error) => {
      // A refused request carries Vercel's own message. A JSON parse error quotes the body,
      // which holds the value, so only its kind is kept.
      if (error.status) throw error
      throw new Error(`${name} could not be read (${error.name})`)
    })
    const value = typeof answer.value === 'string' ? answer.value.trim() : ''
    if (!value)
      throw new Error(
        `${name} (type ${variable.type}) came back empty. Vercel never returns the value of a Sensitive variable.`
      )
    if (/[\r\n]/.test(value)) throw new Error(`${name} holds more than one line`)
    // The runner decodes %25, %0D and %0A in a command's value.
    log(`::add-mask::${value.replaceAll('%', '%25')}`)
    exported.push(`${key}=${value}\n`)
  }
  // Written once all three are read, so a failure exports none of them.
  fs.appendFileSync(githubEnv, exported.join(''))
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  run(process.env).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
