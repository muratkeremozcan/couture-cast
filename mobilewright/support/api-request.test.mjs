import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { describe, test } from 'node:test'
import { request } from '@playwright/test'
import { nativeApiRequest } from './api-request.ts'

/** An API whose first answer is 503 and whose later ones are 200. */
async function recoveringApi(t) {
  const calls = []
  const server = createServer((req, res) => {
    calls.push(req.method)
    res.writeHead(calls.length === 1 ? 503 : 200, { 'content-type': 'application/json' })
    res.end('{}')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const context = await request.newContext()
  t.after(async () => {
    await context.dispose()
    server.close()
  })
  const url = `http://127.0.0.1:${server.address().port}`
  return { calls, apiRequest: nativeApiRequest(context, url) }
}

describe('the kit apiRequest', () => {
  for (const method of ['GET', 'POST'])
    test(`${method} runs once, so a 503 is not hidden behind a later 200`, async (t) => {
      const { calls, apiRequest } = await recoveringApi(t)
      const { status } = await apiRequest({
        method,
        path: '/api/health',
        testStep: false,
      })
      assert.equal(status, 503)
      assert.deepEqual(calls, [method])
    })

  test('a call that asks for a retry gets it', async (t) => {
    const { calls, apiRequest } = await recoveringApi(t)
    const retryConfig = { maxRetries: 1, initialDelayMs: 1 }
    const { status } = await apiRequest({
      method: 'GET',
      path: '/api/health',
      testStep: false,
      retryConfig,
    })
    assert.equal(status, 200)
    assert.equal(calls.length, 2)
  })

  test('checks an answer against a schema, as the library does', async (t) => {
    const { apiRequest } = await recoveringApi(t)
    const call = (schema) =>
      apiRequest({
        method: 'GET',
        path: '/api/health',
        testStep: false,
      }).validateSchema(schema)
    await assert.rejects(call({ type: 'object', required: ['data'] }), /data/)
    assert.equal((await call({ type: 'object' })).status, 200)
  })
})
