// A backend in memory for tests of the shared mobile member: Auth, API and storage over HTTP, and
// the tables its seed and cleanup touch. It keeps the two rules that matter here. Deleting a user takes its
// rows along only while foreign keys are on, and replica mode turns them off.
import { createHash } from 'node:crypto'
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
  communitySubject: 'CommunitySubject',
  communityStreamHead: 'CommunityStreamHead',
}
const CASCADING = [
  'OutfitCapsule',
  'OutfitCapsuleGarment',
  'SavedLocation',
  'EventEnvelope',
  'CommunitySubject',
]

const matches = (row, where = {}) =>
  Object.entries(where).every(([key, wanted]) => {
    if (key === 'OR') return wanted.some((option) => matches(row, option))
    if (wanted?.in && wanted.mode === 'insensitive')
      return wanted.in.some((value) => value.toLowerCase() === row[key]?.toLowerCase())
    if (wanted?.in) return wanted.in.includes(row[key])
    if (wanted && typeof wanted === 'object') return false
    return row[key] === wanted
  })

/** The next id the database would give a signup, always one on the arm the flows cannot use. */
const otherArmId = (number) => {
  for (let index = number; ; index += 100) {
    const id = `drawn-${index}`
    const digest = createHash('sha256').update(`community-experiment:${id}`).digest()
    if (digest[0] % 2 === 1) return id
  }
}

/** Paths that carry an id go by a short name. */
const stepName = (method, pathname) =>
  `${method} ${{ PUT: 'upload', PATCH: 'tags' }[method] ?? pathname}`

/** Locks that wait for each other, as Postgres keeps them until a transaction ends. */
function lockTable() {
  const held = new Map()
  return async (key) => {
    const before = held.get(key)
    let release
    const mine = new Promise((resolve) => (release = resolve))
    held.set(
      key,
      Promise.resolve(before).then(() => mine)
    )
    await before
    return release
  }
}

/**
 * `fail` names the requests and statements to refuse, and `hang` the ones that never answer.
 * `lose` names the requests that do their work and whose answer never arrives.
 * `pause` maps a request to a promise it waits for before it does its work. `signup` changes what a
 * signup answers: `stranger` names another member, `replaced` finishes on a new row for the address.
 * `onStep(name, count)` runs before each request, statement and `BEGIN` does its
 * work, and at `COMMIT`.
 */
export async function fakeMobileBackend(t, options = {}) {
  const {
    fail = {},
    hang = {},
    lose = {},
    pause = {},
    signup,
    onStep = () => undefined,
  } = options
  const auth = new Map()
  const files = new Set()
  const tables = Object.fromEntries(Object.values(MODELS).map((name) => [name, []]))
  const requests = []
  const answered = []
  const counts = {}
  const lock = lockTable()
  let releases = []
  let replica = false
  let next = 0
  let statementTimeout

  const enter = (name) => {
    counts[name] = (counts[name] ?? 0) + 1
    onStep(name, counts[name])
  }

  const findUsers = (url) => {
    const wanted = new URL(url, 'http://fake').searchParams.get('filter')
    const users = [...auth].map(([id, email]) => ({ id, email }))
    return { users: users.filter(({ email }) => email.includes(wanted)) }
  }
  const createUser = (email) => {
    const id = `auth-${auth.size + 1}`
    auth.set(id, email)
    return { id }
  }

  /** A database trigger gives every user a community subject and its stream head. */
  const addUser = (row) => {
    tables.User.push(row)
    tables.CommunitySubject.push({ user_id: row.id })
    tables.CommunityStreamHead.push({ subject: row.id })
    return row
  }
  /** Deletes a user's rows, and what refers to those rows while foreign keys are on. */
  const deleteRows = (name, column, id) => {
    tables[name] = tables[name].filter((row) => row[column] !== id)
    if (name === 'CommunitySubject' && !replica)
      tables.CommunityStreamHead = tables.CommunityStreamHead.filter(
        (row) => row.subject !== id
      )
  }

  /** The API's signup: under the lock of the address, for an Auth user that still exists. */
  const finishSignup = async (authUserId, email) => {
    const release = await lock(`address ${email}`)
    try {
      if (!auth.has(authUserId)) return [401, { message: 'Invalid access token' }]
      // The API has now proven the identity and still holds the lock.
      await pause['signup in its transaction']
      if (signup === 'stranger') return [201, { userId: 'stranger' }]
      let row = tables.User.find((user) => user.email === email)
      if (row && signup === 'replaced') {
        deleteRows('CommunitySubject', 'user_id', row.id)
        deleteRows('User', 'id', row.id)
        row = undefined
      }
      row ??= addUser({ id: otherArmId(next++), email })
      row.auth_user_id = authUserId
      return [201, { userId: row.id }]
    } finally {
      release()
    }
  }
  /** A row that refers to a user waits for the user's row lock, then needs the user to exist. */
  const addLocation = async (userId, body) => {
    const release = await lock(`user ${userId}`)
    try {
      if (!tables.User.some((row) => row.id === userId)) return [500, {}]
      tables.SavedLocation.push({ user_id: userId, ...body })
      return [201, {}]
    } finally {
      release()
    }
  }

  const answer = async (method, url, body, bearer) => {
    const { pathname } = new URL(url, 'http://fake')
    const json = () => JSON.parse(body.toString() || '{}')
    if (fail[`${method} ${pathname}`]) return [500, { message: 'planted failure' }]
    if (pathname === '/auth/v1/admin/users')
      return [200, method === 'GET' ? findUsers(url) : createUser(json().email)]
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
      const email = auth.get(bearer)
      await pause[`${method} ${pathname}`]
      return finishSignup(bearer, email)
    }
    const userId = bearer.includes('.')
      ? JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url')).sub
      : undefined
    const owned = tables.GarmentItem.filter((row) => row.user_id === userId)
    if (pathname === '/api/v1/locations') {
      await pause[`${method} ${pathname}`]
      return addLocation(userId, json())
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
      .on('end', async () => {
        const [pathname] = req.url.split('?')
        const step = stepName(req.method, pathname)
        requests.push(`${req.method} ${pathname}`)
        enter(step)
        const bearer = (req.headers.authorization ?? '').replace('Bearer ', '')
        if (hang[step]) return
        const work = answer(req.method, req.url, Buffer.concat(chunks), bearer)
        answered.push(work)
        const [status, body] = await work
        if (lose[step]) return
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
      enter(`delete ${name}`)
      // A statement takes time, so requests the API still works on can run beside it.
      await new Promise(setImmediate)
      if (fail[`delete ${name}`]) throw new Error('planted failure')
      const gone = tables[name].filter((row) => matches(row, where))
      tables[name] = tables[name].filter((row) => !matches(row, where))
      if (name === 'User' && !replica)
        for (const table of CASCADING)
          for (const { id } of gone) deleteRows(table, 'user_id', id)
    },
    updateMany: async () => undefined,
    create: async ({ data }) => {
      enter(`create ${name}`)
      if (name === 'User') addUser(data)
      else tables[name].push(data)
    },
    upsert: async ({ create }) => {
      enter(`create ${name}`)
      if (fail[`create ${name}`]) throw new Error('planted failure')
      // Postgres cancels a statement that waits past its limit. Without one it waits on.
      if (hang[`create ${name}`])
        await new Promise((_, reject) => {
          if (statementTimeout)
            setTimeout(() => reject(new Error('statement timeout')), statementTimeout)
        })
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
        statementTimeout = undefined
        enter('BEGIN')
        try {
          const result = await work(prisma)
          enter('COMMIT')
          return result
        } finally {
          releases.forEach((release) => release())
          releases = []
        }
      },
      $executeRaw: async (sql) => {
        const role = /session_replication_role = '(\w+)'/.exec(sql.join(''))?.[1]
        if (role) replica = role === 'replica'
      },
      $executeRawUnsafe: async (sql, id) => {
        statementTimeout ??=
          Number(/statement_timeout = (\d+)/.exec(sql)?.[1]) || undefined
        if (sql.includes('pg_advisory_xact_lock')) enter('lock address')
        if (sql.includes('pg_advisory_xact_lock'))
          releases.push(await lock(`address ${id}`))
        if (sql.includes('FOR UPDATE')) releases.push(await lock(`user ${id}`))
        const target = /^DELETE FROM "?(\w+)"? WHERE "(\w+)"/.exec(sql)
        if (target) deleteRows(target[1], target[2], id)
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

  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return {
    url: origin(),
    auth,
    files,
    tables,
    requests,
    /** Resolves when every request the backend took has done its work. */
    settled: () => Promise.all(answered),
    withPrisma: (work) => work(prisma),
  }
}
