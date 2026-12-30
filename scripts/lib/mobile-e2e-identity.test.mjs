// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { describe, test } from 'node:test'
import { createMobileE2EMember } from './mobile-e2e-identity.mjs'

/** A local Auth and API in one. `user-1` is on the `auto` arm, and saving its location fails. */
async function failingBackend(t) {
  const requests = []
  const answer = (method, path) => {
    if (path === '/auth/v1/admin/users') return [200, { id: 'auth-1' }]
    if (path === '/auth/v1/admin/generate_link') return [200, { hashed_token: 'hash' }]
    if (path === '/auth/v1/verify')
      return [200, { access_token: 'token', user: { id: 'auth-1' } }]
    if (path === '/api/v1/auth/signup/federated') return [201, { userId: autoArmUser }]
    if (path === '/api/v1/locations') return [500, { message: 'location refused' }]
    if (path === '/api/v1/wardrobe/garments') return [200, { data: [] }]
    return [200, {}]
  }
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`)
    const [status, body] = answer(req.method, req.url)
    req.resume().on('end', () => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { url: `http://127.0.0.1:${server.address().port}`, requests }
}

// sha256('community-experiment:' + id) starts with an even byte for this id.
const autoArmUser = 'user-1'

describe('the shared mobile end-to-end member', () => {
  test('a seed step that throws removes the member and keeps the cause', async (t) => {
    const { url, requests } = await failingBackend(t)
    const events = []
    await assert.rejects(
      createMobileE2EMember({
        apiBaseUrl: url,
        auth: () => ({ url, anonKey: 'anon', serviceRoleKey: 'service' }),
        withPrisma: async () => events.push('rows removed'),
        cleanupComments: async () => undefined,
        newEmail: () => {
          events.push('address listed')
          return 'member@synthetic.test'
        },
        onSignup: ({ userId, authUserId }) => events.push(`${userId} is ${authUserId}`),
      }),
      /500 .*location refused/
    )
    assert.deepEqual(events, [
      'address listed',
      `${autoArmUser} is auth-1`,
      'rows removed',
    ])
    assert.equal(requests.at(-1), 'DELETE /auth/v1/admin/users/auth-1')
  })

  test('the Maestro runner and the Mobilewright fixture seed through this module', () => {
    for (const file of ['../run-maestro.mjs', '../../mobilewright/fixtures/member.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8')
      const [, names, from] = source.match(
        /import \{([^}]*createMobileE2EMember[^}]*)\} from '([^']+)'/
      )
      assert.match(from, /\/mobile-e2e-identity\.mjs$/, file)
      assert.match(names, /removeMobileE2EMember/, file)
    }
  })
})
