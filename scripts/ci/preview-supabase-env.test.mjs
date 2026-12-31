import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { run } from './preview-supabase-env.mjs'

const script = fileURLToPath(new URL('./preview-supabase-env.mjs', import.meta.url))
const branch = 'feat/keys'
const names = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']

const variable = (key, id, extra = {}) => ({
  key,
  id,
  type: 'encrypted',
  target: ['preview'],
  ...extra,
})

/** One general preview variable per key, and the value each id answers with. */
const general = () => ({
  envs: names.map((key, index) => variable(key, `general-${index}`)),
  values: {
    'general-0': 'https://synthetic.supabase.test',
    'general-1': 'synthetic-anon-key',
    'general-2': 'synthetic-service-role-key',
  },
})

/** Vercel's REST API: the team, the project, its variable list and one decrypted value. */
function vercel({ envs, values, bodies = {} }) {
  const requests = []
  const fetchImpl = async (url, init) => {
    const { pathname, searchParams } = new URL(url)
    requests.push(`${init.method} ${pathname}`)
    assert.equal(init.headers.Authorization, 'Bearer synthetic-token')
    const json = (body) => new Response(JSON.stringify(body), { status: 200 })
    if (pathname === '/v2/teams/the-team') return json({ id: 'team_1' })
    assert.equal(searchParams.get('teamId'), 'team_1')
    if (pathname === '/v9/projects/the-api') return json({ id: 'prj_1' })
    if (pathname === '/v9/projects/prj_1/env') return json({ envs })
    const id = pathname.match(/^\/v1\/projects\/prj_1\/env\/(.+)$/)?.[1]
    assert.ok(id, `unexpected request ${pathname}`)
    if (id in bodies) return new Response(bodies[id].body, { status: bodies[id].status })
    return json({ key: 'ignored', value: values[id] })
  }
  return { fetchImpl, requests }
}

/** Runs the step against a fake Vercel and returns what it printed and exported. */
async function step(setup, overrides = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-supabase-env-'))
  const githubEnv = path.join(directory, 'github-env')
  fs.writeFileSync(githubEnv, 'EARLIER=kept\n')
  const printed = []
  const api = vercel(setup)
  let failure
  try {
    await run(
      {
        VERCEL_TOKEN: 'synthetic-token',
        VERCEL_TEAM_SLUG: 'the-team',
        VERCEL_API_PROJECT_SLUG: 'the-api',
        GIT_REF: branch,
        GITHUB_ENV: githubEnv,
        ...overrides,
      },
      {
        fetchImpl: api.fetchImpl,
        // What the runner sees when the line is printed: nothing may be exported before it.
        log: (line) =>
          printed.push({ line, exported: fs.readFileSync(githubEnv, 'utf8') }),
      }
    )
  } catch (error) {
    failure = error
  }
  const exported = fs.readFileSync(githubEnv, 'utf8')
  fs.rmSync(directory, { recursive: true, force: true })
  return { printed, exported, failure, requests: api.requests }
}

const lines = (result) => result.printed.map((entry) => entry.line)

test('masks each value before exporting the three keys, and prints nothing else', async () => {
  const result = await step(general())
  assert.equal(result.failure, undefined)
  assert.deepEqual(lines(result), [
    '::add-mask::https://synthetic.supabase.test',
    '::add-mask::synthetic-anon-key',
    '::add-mask::synthetic-service-role-key',
  ])
  for (const entry of result.printed) assert.equal(entry.exported, 'EARLIER=kept\n')
  assert.equal(
    result.exported,
    'EARLIER=kept\n' +
      'SUPABASE_URL=https://synthetic.supabase.test\n' +
      'SUPABASE_ANON_KEY=synthetic-anon-key\n' +
      'SUPABASE_SERVICE_ROLE_KEY=synthetic-service-role-key\n'
  )
})

test('reads only the variables a preview of the branch reads, the branch one first', async () => {
  const { envs, values } = general()
  const others = [
    variable('SUPABASE_URL', 'production', { target: ['production'] }),
    variable('SUPABASE_URL', 'another-branch', { gitBranch: 'feat/other' }),
    // Vercel gives a target as a list or as one string.
    variable('SUPABASE_SERVICE_ROLE_KEY', 'this-branch', {
      gitBranch: branch,
      target: 'preview',
    }),
  ]
  const result = await step({
    // The other entries come first and last, so list order decides nothing.
    envs: [others[0], others[1], ...envs, others[2]],
    values: { ...values, 'this-branch': 'branch-service-role-key' },
  })
  assert.equal(result.failure, undefined)
  assert.match(result.exported, /^SUPABASE_URL=https:\/\/synthetic\.supabase\.test$/m)
  assert.match(result.exported, /^SUPABASE_SERVICE_ROLE_KEY=branch-service-role-key$/m)
  assert.deepEqual(
    result.requests.filter((request) => request.includes('/v1/')),
    [
      'GET /v1/projects/prj_1/env/general-0',
      'GET /v1/projects/prj_1/env/general-1',
      'GET /v1/projects/prj_1/env/this-branch',
    ]
  )
})

test('fails on a key with no preview variable and exports nothing', async () => {
  const { envs, values } = general()
  const result = await step({
    envs: [...envs.slice(0, 2), variable(names[2], 'prod', { target: ['production'] })],
    values,
  })
  assert.equal(
    result.failure?.message,
    'the-api has no preview variable SUPABASE_SERVICE_ROLE_KEY'
  )
  assert.equal(result.exported, 'EARLIER=kept\n')
})

test('fails on an empty value and says Vercel never returns a Sensitive one', async () => {
  for (const value of [undefined, '', '  \n']) {
    const { envs, values } = general()
    envs[2] = variable(names[2], 'general-2', { type: 'sensitive' })
    const result = await step({ envs, values: { ...values, 'general-2': value } })
    assert.equal(
      result.failure?.message,
      'the-api preview SUPABASE_SERVICE_ROLE_KEY (type sensitive) came back empty. ' +
        'Vercel never returns the value of a Sensitive variable.'
    )
    assert.equal(result.exported, 'EARLIER=kept\n')
  }
})

test('fails on a value of several lines without printing any of it', async () => {
  for (const separator of ['\n', '\r']) {
    const { envs, values } = general()
    const value = `first-half${separator}second-half`
    const result = await step({ envs, values: { ...values, 'general-1': value } })
    assert.equal(
      result.failure?.message,
      'the-api preview SUPABASE_ANON_KEY holds more than one line'
    )
    assert.doesNotMatch(lines(result).join('\n'), /half/)
    assert.equal(result.exported, 'EARLIER=kept\n')
  }
})

test('masks a percent sign the way the runner reads it and exports it unchanged', async () => {
  const { envs, values } = general()
  const result = await step({
    envs,
    values: { ...values, 'general-2': 'synthetic%0Akey' },
  })
  assert.equal(result.failure, undefined)
  assert.equal(lines(result)[2], '::add-mask::synthetic%250Akey')
  assert.match(result.exported, /^SUPABASE_SERVICE_ROLE_KEY=synthetic%0Akey$/m)
})

test('keeps a value out of the error when the answer is not JSON', async () => {
  const result = await step({
    ...general(),
    bodies: { 'general-2': { status: 200, body: 'synthetic-service-role-key' } },
  })
  assert.equal(
    result.failure?.message,
    'the-api preview SUPABASE_SERVICE_ROLE_KEY could not be read (SyntaxError)'
  )
  assert.equal(result.exported, 'EARLIER=kept\n')
})

test('reports the status Vercel refused a value with', async () => {
  const result = await step({
    ...general(),
    bodies: {
      'general-0': { status: 403, body: '{"error":{"message":"Not authorized"}}' },
    },
  })
  assert.equal(
    result.failure?.message,
    'Vercel GET /v1/projects/prj_1/env/general-0 answered 403: Not authorized'
  )
})

test('requires its inputs before any request', async () => {
  for (const name of [
    'VERCEL_TOKEN',
    'VERCEL_TEAM_SLUG',
    'VERCEL_API_PROJECT_SLUG',
    'GITHUB_ENV',
  ]) {
    const result = await step(general(), { [name]: '' })
    assert.equal(result.failure?.message, `${name} is required`)
    assert.deepEqual(result.requests, [])
  }
})

test('the command fails with the reason when an input is missing', () => {
  const result = spawnSync(process.execPath, [script], {
    env: { PATH: process.env.PATH },
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.equal(result.stderr, 'VERCEL_TOKEN is required\n')
  assert.equal(result.stdout, '')
})

test('the preview E2E run gets the keys from this step and scans its artifacts for them', () => {
  const workflow = parse(
    fs.readFileSync(
      new URL('../../.github/workflows/rwf-e2e.yml', import.meta.url),
      'utf8'
    )
  )
  const { steps } = workflow.jobs.e2e
  const named = (name) => steps.findIndex((entry) => entry.name === name)
  const read = named('Read the preview Supabase keys')
  const playwright = named('Run Playwright')
  assert.ok(read >= 0 && read < playwright, 'the keys are read before Playwright runs')
  assert.equal(steps[read].if, "inputs.test_env == 'preview'")
  assert.equal(steps[read].run, 'node scripts/ci/preview-supabase-env.mjs')
  assert.deepEqual(steps[read].env, {
    VERCEL_TOKEN: '${{ secrets.VERCEL_TOKEN }}',
    VERCEL_TEAM_SLUG: '${{ inputs.vercel_team_slug }}',
    VERCEL_API_PROJECT_SLUG: '${{ inputs.vercel_api_project_slug }}',
    GIT_REF: '${{ steps.resolve_branch.outputs.branch }}',
  })
  const scan = steps[named('Check Playwright artifacts for secret values')]
  // A step env of the same name, empty or not, would replace what the step exported.
  for (const later of [steps[playwright], scan])
    for (const name of names) assert.equal(later.env[name], undefined, name)
  // Preview only: a local run's key is the local stack's published demo key.
  assert.match(
    scan.run,
    /,GH_TOKEN\$\{\{ inputs\.test_env == 'preview' && ',SUPABASE_SERVICE_ROLE_KEY' \|\| '' \}\} /
  )
  // Preview runs mint real session tokens, which no secret name holds.
  assert.ok(
    scan.run.includes(
      " ${{ (inputs.test_env == 'prod' || inputs.test_env == 'preview') && '--reject-jwt' || '' }} "
    ),
    'preview and prod refuse a JWT in an artifact'
  )
})

test('a preview run refuses a custom URL that would carry the keys unencrypted', () => {
  const { steps } = parse(
    fs.readFileSync(
      new URL('../../.github/workflows/rwf-e2e.yml', import.meta.url),
      'utf8'
    )
  ).jobs.e2e
  const named = (name) => steps.findIndex((entry) => entry.name === name)
  const guard = named('Refuse unencrypted custom URLs on preview')
  assert.ok(guard >= 0 && guard < named('Read the preview Supabase keys'))
  assert.equal(steps[guard].if, "inputs.test_env == 'preview'")
  assert.deepEqual(steps[guard].env, {
    CUSTOM_BASE_URL: '${{ inputs.custom_base_url }}',
    CUSTOM_API_BASE_URL: '${{ inputs.custom_api_base_url }}',
  })
  const code = (web, api) =>
    spawnSync('bash', ['-e', '-c', steps[guard].run], {
      env: {
        PATH: process.env.PATH,
        CUSTOM_BASE_URL: web,
        CUSTOM_API_BASE_URL: api,
      },
    }).status
  assert.equal(code('', ''), 0)
  assert.equal(code('https://web.example.test', 'https://api.example.test'), 0)
  assert.equal(code('http://web.example.test', ''), 1)
  assert.equal(code('', 'http://api.example.test'), 1)
})
