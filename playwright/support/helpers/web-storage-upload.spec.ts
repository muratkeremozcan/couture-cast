// @vitest-environment jsdom
// Learning path Step 58: Image uploads straight to storage.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#image-uploads-straight-to-storage
//
// Guard for DEPLOYED-UP-03 (wardrobe-upload-deployed.spec.ts): the storage PUT that case sends
// from the deployed web page must be the PUT the web app sends. The web side here is the real
// `uploadGarmentImageFromWeb` with only `fetch` stubbed, so a header, method or body change in
// the web upload (or in the shared `uploadGarmentBytes`) that the deployed case does not
// follow turns this red. jsdom because the web module reads the session token from
// sessionStorage.
import { Blob as NodeBlob } from 'node:buffer'
import { createHash } from 'node:crypto'
import type { Page } from '@playwright/test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  currentUploadSession,
  forgetAllUploadAttempts,
  setUploadAttemptAccount,
} from '../../../apps/web/src/lib/upload-attempts'
import {
  uploadGarmentImageFromWeb,
  WEB_ACCESS_TOKEN_STORAGE_KEY,
} from '../../../apps/web/src/lib/wardrobe'
import { pageFetch, putGarmentBytesAsWeb } from './web-storage-upload'

const UPLOAD_URL =
  'https://project.supabase.co/storage/v1/object/upload/sign/wardrobe-images/staging/user-1/garment/session-1.jpg?token=signed'
const UPLOAD_TOKEN = 'upload-token-1'
const BEARER = 'member-bearer'
const PHOTO = Buffer.from('jpeg bytes standing in for a phone photo')

/** The CORS-safelisted request headers; any other header makes the browser preflight. */
const CORS_SAFELISTED = new Set(['accept', 'accept-language', 'content-language'])

interface SentRequest {
  url: string
  method: string
  headers: Record<string, string>
  bodyType: string
  body: Buffer
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.href : input.url
}

function headerRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {}
  headers.forEach((value, name) => (record[name] = value))
  return record
}

async function sentRequest(
  input: RequestInfo | URL,
  init: RequestInit | undefined
): Promise<SentRequest> {
  const body = init?.body as Blob
  return {
    url: requestUrl(input),
    method: init?.method ?? 'GET',
    headers: headerRecord(new Headers(init?.headers)),
    bodyType: body.type,
    body: Buffer.from(await body.arrayBuffer()),
  }
}

const photoBlob = () => new NodeBlob([PHOTO], { type: 'image/jpeg' }) as unknown as Blob

const testPut = () => ({
  uploadUrl: UPLOAD_URL,
  uploadToken: UPLOAD_TOKEN,
  bearerToken: BEARER,
  mimeType: 'image/jpeg' as const,
  body: photoBlob(),
})

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Runs the web app's garment upload and returns the storage PUT it sent. */
async function webStoragePut(): Promise<SentRequest> {
  window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, BEARER)
  let put: SentRequest | undefined
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = requestUrl(input)
      if (url.includes('/wardrobe/upload-url')) {
        return json(
          {
            data: {
              garmentId: 'garment-1',
              uploadSessionId: 'session-1',
              uploadUrl: UPLOAD_URL,
              uploadToken: UPLOAD_TOKEN,
              requiredHeaders: { 'content-type': 'image/jpeg' },
              expiresAt: '2026-08-09T10:00:00.000Z',
            },
          },
          201
        )
      }
      if (url === UPLOAD_URL) {
        put = await sentRequest(input, init)
        return new Response(null, { status: 200 })
      }
      if (url.includes('/wardrobe/garments')) {
        return json(
          {
            data: {
              id: 'garment-1',
              status: 'awaiting_tags',
              category: null,
              material: null,
              comfortRange: null,
              tagsConfirmedAt: null,
              fileSizeBytes: PHOTO.byteLength,
              mimeType: 'image/jpeg',
              retentionStatus: 'active',
              createdAt: '2026-08-04T09:25:00.000Z',
              committedAt: '2026-08-04T09:26:22.000Z',
              imageAccess: null,
            },
          },
          201
        )
      }
      throw new Error(`Unhandled fetch in guard: ${url}`)
    })
  )
  await uploadGarmentImageFromWeb({
    uploadSession: currentUploadSession(),
    prepared: {
      blob: photoBlob(),
      mimeType: 'image/jpeg',
      sha256: createHash('sha256').update(PHOTO).digest('hex'),
      widthPx: 3024,
      heightPx: 4032,
    },
  })
  if (!put) throw new Error('the web upload sent no storage PUT')
  return put
}

/** A stand-in page whose evaluate runs the function here, against a stubbed browser fetch. */
const inlinePage = {
  evaluate: (fn: (arg: unknown) => unknown, arg: unknown) => Promise.resolve(fn(arg)),
} as unknown as Pick<Page, 'evaluate'>

afterEach(() => {
  setUploadAttemptAccount(null)
  forgetAllUploadAttempts()
  window.sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('putGarmentBytesAsWeb', () => {
  it('sends the storage PUT the web garment upload sends: same URL, method, headers and body', async () => {
    const web = await webStoragePut()
    vi.unstubAllGlobals()

    let sent: SentRequest | undefined
    const answer = await putGarmentBytesAsWeb(testPut(), async (input, init) => {
      sent = await sentRequest(input, init)
      return new Response(null, { status: 200 })
    })

    expect(answer.status).toBe(200)
    expect(sent).toEqual(web)
    // Spelled out once, so a reader of the deployed case knows what reaches storage.
    expect(web.method).toBe('PUT')
    expect(web.headers).toEqual({
      authorization: `Bearer ${BEARER}`,
      'x-upload-token': UPLOAD_TOKEN,
      'content-type': 'image/jpeg',
      'cache-control': 'private, max-age=0',
    })
    expect(web.bodyType).toBe('image/jpeg')
    expect(web.body.equals(PHOTO)).toBe(true)
  })

  it('carries headers outside the CORS safelist, so the browser must preflight it', async () => {
    const web = await webStoragePut()

    expect(
      Object.keys(web.headers).filter((name) => !CORS_SAFELISTED.has(name))
    ).not.toEqual([])
  })

  it('answers with what storage said when the web helper refuses the answer', async () => {
    const refusal = { statusCode: '403', error: 'Unauthorized', message: 'bad token' }

    const answer = await putGarmentBytesAsWeb(testPut(), () =>
      Promise.resolve(json(refusal, 403))
    )

    expect(answer).toEqual({ status: 403, body: JSON.stringify(refusal) })
  })
})

describe('pageFetch', () => {
  it('hands the browser the request unchanged, with its body as a Blob of the same type, and refuses redirects', async () => {
    // The page's own Blob: jsdom's lacks arrayBuffer(), which reading the relayed body needs.
    vi.stubGlobal('Blob', NodeBlob)
    let browserInit: RequestInit | undefined
    let browserUrl: string | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        browserUrl = requestUrl(input)
        browserInit = init
        return Promise.resolve(new Response('stored', { status: 200 }))
      })
    )
    let direct: SentRequest | undefined
    await putGarmentBytesAsWeb(testPut(), async (input, init) => {
      direct = await sentRequest(input, init)
      return new Response(null, { status: 200 })
    })

    const answer = await putGarmentBytesAsWeb(testPut(), pageFetch(inlinePage))

    expect(answer).toEqual({ status: 200, body: 'stored' })
    expect(await sentRequest(browserUrl ?? '', browserInit)).toEqual(direct)
    expect(browserInit?.redirect).toBe('error')
  })

  it('reports a request the browser never answered, the way a refused CORS preflight fails', async () => {
    vi.stubGlobal('Blob', NodeBlob)
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    )

    await expect(putGarmentBytesAsWeb(testPut(), pageFetch(inlinePage))).rejects.toThrow(
      /sent no PUT to https:\/\/project\.supabase\.co.*CORS preflight.*Failed to fetch/
    )
  })
})
