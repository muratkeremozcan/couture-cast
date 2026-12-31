// Learning path Step 137: Pictures of the smallest phone.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-137-pictures-of-the-smallest-phone
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { afterEach, describe, test } from 'node:test'
import { startTodayVisualFixtures } from './today-visual-fixtures.mjs'

const GARMENT = 'garment-1'
const RITUAL = '/api/v1/ritual'
const GARMENTS = '/api/v1/wardrobe/garments'
const RAIN = { temperature: 10, condition: 'rain' }

const open = []
afterEach(async () => {
  for (const server of open.splice(0).reverse()) await server.close()
})

/** An API with one snowy hour and one rainy hour. It notes who asked for what. */
async function startApi(hourly = [{ temperature: 6, condition: 'snow' }, RAIN]) {
  const requests = []
  const server = http.createServer((request, response) => {
    const { url, headers } = request
    requests.push({ method: request.method, url, authorization: headers.authorization })
    const body = url.startsWith(RITUAL)
      ? {
          data: {
            weather: {
              hourly: hourly.map((hour, index) => ({ ...hour, forecastAt: `h${index}` })),
            },
            outfits: [{ garmentIds: ['from-the-api'], displayGarments: [] }],
          },
        }
      : { data: [{ id: 'from-the-api' }] }
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify(body))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  open.push({
    close: () => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    },
  })
  return { origin: `http://127.0.0.1:${server.address().port}`, requests }
}

async function startProxy(options, hourly) {
  const api = await startApi(hourly)
  const proxy = await startTodayVisualFixtures({
    apiOrigin: api.origin,
    garmentId: GARMENT,
    ...options,
  })
  open.push(proxy)
  const get = (path, authorization, headers = {}) =>
    fetch(`http://127.0.0.1:${proxy.port}${path}`, {
      headers: { ...(authorization && { authorization }), ...headers },
    })
  const show = (variant) => fetch(proxy.controlUrl + variant, { method: 'POST' })
  return { api, proxy, get, show }
}

const photoOf = async (response) => {
  const { data } = await response.json()
  return data.outfits[0].displayGarments[0]?.imageAccess.url
}

describe('where the app reaches the photos', () => {
  test('is the host and the own port of the proxy by default', async () => {
    const { proxy, get } = await startProxy({
      mobileHost: '10.0.2.2',
      accessToken: 'token',
    })
    assert.equal(proxy.mobileOrigin, `http://10.0.2.2:${proxy.port}`)
    assert.equal(
      await photoOf(await get(RITUAL, 'Bearer token')),
      `http://10.0.2.2:${proxy.port}/__today_visual/photo.png`
    )
  })

  test('is the given origin for an app with a fixed API address', async () => {
    const { proxy, get } = await startProxy({
      mobileOrigin: 'http://127.0.0.1:4088',
      accessToken: 'token',
    })
    assert.equal(proxy.mobileOrigin, 'http://127.0.0.1:4088')
    assert.equal(
      await photoOf(await get(RITUAL, 'Bearer token')),
      'http://127.0.0.1:4088/__today_visual/photo.png'
    )
    assert.equal(proxy.controlUrl, `http://127.0.0.1:${proxy.port}/__today_visual/`)
  })
})

describe('whose Today is replaced', () => {
  const outfitFor = async (get, authorization) =>
    (await (await get(RITUAL, authorization)).json()).data.outfits[0].garmentIds
  const REPLACED = [GARMENT, 'default-bottom', 'default-shoes']

  test('is the holder of the token by default', async () => {
    const { get } = await startProxy({ mobileHost: '127.0.0.1', accessToken: 'token' })
    assert.deepEqual(await outfitFor(get, 'Bearer token'), REPLACED)
    assert.deepEqual(await outfitFor(get, 'Bearer other'), ['from-the-api'])
    assert.deepEqual(await outfitFor(get), ['from-the-api'])
  })

  test('is whoever `isMember` accepts, and the API sees that token', async () => {
    const { api, get } = await startProxy({
      mobileHost: '127.0.0.1',
      isMember: (authorization) => authorization === 'Bearer from-the-app',
    })
    assert.deepEqual(await outfitFor(get, 'Bearer from-the-app'), REPLACED)
    assert.equal(api.requests.at(-1).authorization, 'Bearer from-the-app')
    assert.deepEqual(await outfitFor(get, 'Bearer other'), ['from-the-api'])
  })
})

describe('the variants', () => {
  const options = { mobileHost: '127.0.0.1', accessToken: 'token' }

  test('give every hour the seeded rain and keep its time', async () => {
    const { get } = await startProxy(options)
    const { data } = await (await get(RITUAL, 'Bearer token')).json()
    assert.deepEqual(data.weather.hourly, [
      { ...RAIN, forecastAt: 'h0' },
      { ...RAIN, forecastAt: 'h1' },
    ])
  })

  test('answer 502 when the seed has no rain hour', async () => {
    const { get } = await startProxy(options, [{ temperature: 6, condition: 'snow' }])
    assert.equal((await get(RITUAL, 'Bearer token')).status, 502)
  })

  test('missing: the photo answers 404, and the probe says that it was asked for', async () => {
    const { proxy, get, show } = await startProxy(options)
    assert.equal((await show('missing')).status, 204)
    const photo = await photoOf(await get(RITUAL, 'Bearer token'))
    assert.equal(photo, `${proxy.mobileOrigin}/__today_visual/missing.png`)
    assert.equal((await fetch(photo)).status, 404)
    assert.equal((await fetch(`${proxy.controlUrl}missing-requested`)).status, 204)
  })

  test('missing again: only a new request for the photo counts', async () => {
    const { proxy, show } = await startProxy(options)
    const probe = () =>
      fetch(`${proxy.controlUrl}missing-requested`, { signal: AbortSignal.timeout(300) })
    await show('missing')
    await fetch(`${proxy.controlUrl}missing.png`)
    assert.equal((await probe()).status, 204)
    await show('missing')
    await assert.rejects(probe(), { name: 'TimeoutError' })
  })

  test('full: the photo is the picture of the top', async () => {
    const { get } = await startProxy(options)
    const { pathname } = new URL(await photoOf(await get(RITUAL, 'Bearer token')))
    const photo = await get(pathname)
    assert.equal(photo.status, 200)
    assert.equal(photo.headers.get('content-type'), 'image/png')
    const top = '../../apps/api/test/fixtures/garment-tagging/neutral-top.png'
    assert.deepEqual(
      Buffer.from(await photo.arrayBuffer()),
      readFileSync(new URL(top, import.meta.url))
    )
  })

  test('a write of the member reaches the API', async () => {
    const { api, proxy, show } = await startProxy(options)
    await show('empty')
    for (const path of [RITUAL, GARMENTS]) {
      const answer = await fetch(`http://127.0.0.1:${proxy.port}${path}`, {
        method: 'POST',
        headers: { authorization: 'Bearer token', 'x-couture-today-wardrobe': '1' },
      })
      await answer.arrayBuffer()
      const { method, url } = api.requests.at(-1)
      assert.deepEqual([method, url], ['POST', path])
    }
  })

  test('empty: Today has no garment, and only its own read finds an empty closet', async () => {
    const { get, show } = await startProxy(options)
    await show('empty')
    assert.equal(await photoOf(await get(RITUAL, 'Bearer token')), undefined)
    const garments = async (headers) =>
      (await (await get(GARMENTS, 'Bearer token', headers)).json()).data
    assert.deepEqual(await garments({ 'x-couture-today-wardrobe': '1' }), [])
    assert.deepEqual(await garments(), [{ id: 'from-the-api' }])
  })
})
