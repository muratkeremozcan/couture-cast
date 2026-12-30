// A backend in memory for tests of the shared mobile member: Auth, API and storage over HTTP, and
// the tables its seed and cleanup touch. It keeps the two rules that matter here. Deleting a user takes its
// rows along only while foreign keys are on, and replica mode turns them off.
import { createServer } from 'node:http'

const MODELS = {
  user: 'User',
  garmentItem: 'GarmentItem',
  outfitCapsule: 'OutfitCapsule',
  outfitCapsuleGarment: 'OutfitCapsuleGarment',
  lookbookPost: 'LookbookPost',
  savedLocation: 'SavedLocation',
  eventEnvelope: 'EventEnvelope',
  auditLog: 'AuditLog',
  premiumEntitlement: 'PremiumEntitlement',
}
const CASCADING = [
  'OutfitCapsule',
  'OutfitCapsuleGarment',
  'SavedLocation',
  'EventEnvelope',
]

const matches = (row, where = {}) =>
  Object.entries(where).every(([key, wanted]) => {
    if (key === 'OR') return wanted.some((option) => matches(row, option))
    if (wanted?.in) return wanted.in.includes(row[key])
    if (wanted && typeof wanted === 'object') return false
    return row[key] === wanted
  })

/** `userIds` are the ids the next signups get. `fail` names the requests and statements to refuse. */
export async function fakeMobileBackend(t, { userIds, fail = {} }) {
  const auth = new Map()
  const files = new Set()
  const tables = Object.fromEntries(Object.values(MODELS).map((name) => [name, []]))
  const requests = []
  let replica = false
  let next = 0

  const answer = (method, url, body, bearer) => {
    const { pathname } = new URL(url, 'http://fake')
    const json = () => JSON.parse(body.toString() || '{}')
    if (fail[`${method} ${pathname}`]) return [500, { message: 'planted failure' }]
    if (pathname === '/auth/v1/admin/users') {
      const id = `auth-${auth.size + 1}`
      auth.set(id, json().email)
      return [200, { id }]
    }
    if (pathname === '/auth/v1/admin/generate_link')
      return [200, { hashed_token: json().email }]
    if (pathname === '/auth/v1/verify') {
      const [id] = [...auth].find(([, email]) => email === json().token_hash)
      return [200, { access_token: id, user: { id } }]
    }
    if (pathname.startsWith('/auth/v1/admin/users/')) {
      return [auth.delete(pathname.split('/').at(-1)) ? 200 : 404, {}]
    }
    if (pathname === '/api/v1/auth/signup/federated') {
      const id = userIds[next++]
      tables.User.push({ id, email: auth.get(bearer) })
      return [201, { userId: id }]
    }
    const userId = bearer.includes('.')
      ? JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url')).sub
      : undefined
    const owned = tables.GarmentItem.filter((row) => row.user_id === userId)
    if (pathname === '/api/v1/locations') {
      tables.SavedLocation.push({ user_id: userId, ...json() })
      return [201, {}]
    }
    if (pathname === '/api/v1/wardrobe/upload-url') {
      const id = `garment-${tables.GarmentItem.length + requests.length}`
      tables.GarmentItem.push({
        id,
        user_id: userId,
        status: 'awaiting_tags',
        retention_status: 'active',
      })
      return [
        201,
        {
          data: {
            garmentId: id,
            uploadSessionId: id,
            uploadToken: 'token',
            uploadUrl: `${origin()}/storage/v1/object/upload/sign/wardrobe-images/wardrobe/${userId}/${id}.png?token=x`,
          },
        },
      ]
    }
    if (method === 'PUT') {
      files.add(pathname.split('/upload/sign/wardrobe-images/')[1])
      return [200, {}]
    }
    if (method === 'DELETE') {
      // The real API only marks the garment here. A worker deletes its row and file later.
      owned.find((row) => pathname.endsWith(row.id)).retention_status =
        'deletion_requested'
      return [204]
    }
    if (method === 'PATCH') {
      const row = owned.find(({ id }) => pathname.includes(id))
      Object.assign(row, json(), { status: 'ready' })
    }
    return [200, { data: owned }]
  }
  const server = createServer((req, res) => {
    const chunks = []
    req
      .on('data', (chunk) => chunks.push(chunk))
      .on('end', () => {
        requests.push(`${req.method} ${req.url.split('?')[0]}`)
        const bearer = (req.headers.authorization ?? '').replace('Bearer ', '')
        const [status, body] = answer(req.method, req.url, Buffer.concat(chunks), bearer)
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(body ? JSON.stringify(body) : undefined)
      })
  })
  const origin = () => `http://127.0.0.1:${server.address().port}`
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  const model = (name) => ({
    findMany: async ({ where, take }) =>
      tables[name].filter((row) => matches(row, where)).slice(0, take),
    deleteMany: async ({ where }) => {
      if (fail[`delete ${name}`]) throw new Error('planted failure')
      const gone = tables[name].filter((row) => matches(row, where))
      tables[name] = tables[name].filter((row) => !matches(row, where))
      if (name === 'User' && !replica)
        for (const table of CASCADING)
          tables[table] = tables[table].filter(
            (row) => !gone.some((user) => user.id === row.user_id)
          )
    },
    updateMany: async () => undefined,
    upsert: async ({ create }) => {
      if (fail[`create ${name}`]) throw new Error('planted failure')
      tables[name].push(create)
    },
  })
  // Tables the cleanup empties that these tests do not fill.
  const untouched = {
    findMany: async () => [],
    deleteMany: async () => undefined,
    updateMany: async () => undefined,
  }
  const prisma = new Proxy(
    {
      $transaction: async (work) => {
        replica = false
        return work(prisma)
      },
      $executeRaw: async (sql) => {
        if (sql.join('').includes("'replica'")) replica = true
      },
      $executeRawUnsafe: async (sql, id) => {
        const target = /^DELETE FROM "?(\w+)"? WHERE "(\w+)"/.exec(sql)
        if (target)
          tables[target[1]] = tables[target[1]].filter((row) => row[target[2]] !== id)
      },
      $queryRawUnsafe: async (sql, wanted) => {
        const target = /SELECT DISTINCT "(\w+)" AS id FROM "?(\w+)"?/.exec(sql)
        if (target)
          return tables[target[2]]
            .filter((row) => wanted.includes(row[target[1]]))
            .map((row) => ({ id: row[target[1]] }))
        const all = [...CASCADING, 'GarmentItem', 'LookbookPost', 'AuditLog']
        return (sql.includes('confdeltype') ? CASCADING : all).map((table) => ({
          table: `"${table}"`,
          column: 'user_id',
        }))
      },
    },
    { get: (own, name) => own[name] ?? (MODELS[name] ? model(MODELS[name]) : untouched) }
  )

  t.after(() => server.close())
  return {
    url: origin(),
    auth,
    files,
    tables,
    requests,
    withPrisma: (work) => work(prisma),
  }
}
