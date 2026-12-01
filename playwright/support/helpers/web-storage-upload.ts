// Learning path Step 58: Image uploads straight to storage.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#image-uploads-straight-to-storage
//
// The deployed upload case (DEPLOYED-UP-03) puts a photo's bytes at the signed storage URL the
// way the web app does, from a page on the web origin. A PUT from Node carries no Origin and
// never meets the browser's CORS rules, so a storage CORS or allowed-header change that breaks
// every member's upload would leave it green. Here the shared `uploadGarmentBytes` builds the
// request (so a header the web adds is a header the test sends), and `pageFetch` hands the
// built request to the browser to send.
import type { Page } from '@playwright/test'
import {
  uploadGarmentBytes,
  WARDROBE_UPLOAD_CACHE_CONTROL,
} from '@couture/api-client/contracts/http'

export type GarmentPhotoMimeType = 'image/jpeg' | 'image/png' | 'image/webp'

export interface WebGarmentPut {
  /** The signed storage URL from the allocation answer. */
  uploadUrl: string
  /** The allocation answer's `uploadToken`. */
  uploadToken: string
  /** The member's API bearer, which the web sends on the storage PUT too. */
  bearerToken: string
  mimeType: GarmentPhotoMimeType
  /** The encoded photo; the web sends the Blob its canvas produced. */
  body: Blob
}

/** What storage answered the PUT, whether or not the web helper accepted it. */
export interface StoragePutAnswer {
  status: number
  body: string
}

/**
 * Sends a garment photo's bytes with the request `uploadGarmentImageFromWeb`
 * (apps/web/src/lib/wardrobe.ts) sends: the shared `uploadGarmentBytes` with the options that
 * call site passes. Only what never reaches the wire is left out: progress callbacks, the abort
 * signal and the 30 s deadline (the test's own timeout bounds the run). The guard spec
 * web-storage-upload.spec.ts fails when the two requests differ.
 *
 * Answers with storage's status and body so the caller asserts the exact status. Throws only
 * when no answer arrived at all, which is how a browser reports a refused CORS preflight.
 */
export async function putGarmentBytesAsWeb(
  put: WebGarmentPut,
  fetchFn: typeof fetch
): Promise<StoragePutAnswer> {
  let answer: StoragePutAnswer | undefined
  const recordingFetch: typeof fetch = async (input, init) => {
    const response = await fetchFn(input, init)
    answer = { status: response.status, body: await response.clone().text() }
    return response
  }
  try {
    await uploadGarmentBytes({
      cacheControl: WARDROBE_UPLOAD_CACHE_CONTROL,
      acceptExistingObject: true,
      uploadUrl: put.uploadUrl,
      // The deployed web app reaches the API through its own /api/v1 rewrite, so its base is
      // '' (resolveWebApiBaseUrl). A storage URL is used as given either way.
      apiBaseUrl: '',
      uploadToken: put.uploadToken,
      bearerToken: put.bearerToken,
      mimeType: put.mimeType,
      body: put.body,
      fetchFn: recordingFetch,
    })
  } catch (error) {
    // A non-2xx answer: the caller's status assertion reports it with storage's own body.
    if (answer) return answer
    throw error
  }
  if (!answer) throw new Error('uploadGarmentBytes finished without sending a request')
  return answer
}

/** The part of a request that crosses into the page; everything else is rebuilt there. */
interface PageRequest {
  url: string
  method: string
  headers: [string, string][]
  body: Uint8Array<ArrayBuffer>
  bodyType: string
}

interface PageAnswer {
  status: number
  statusText: string
  headers: [string, string][]
  body: string
}

/**
 * A `fetch` that sends each request from inside `page`, so it carries the page's origin and
 * the browser applies CORS (a preflight for the non-safelisted headers) exactly as it does for
 * a member. The method, headers and bytes are passed through unchanged, and the body is rebuilt
 * as a Blob of the same type, which is what the web app hands to fetch.
 *
 * The browser fetch refuses redirects: a redirect could carry the bytes to a host the caller's
 * checks never saw. That setting is client-side only and changes nothing on the wire.
 *
 * playwright-utils deviation: the request runs through page.evaluate, not apiRequest or
 * interceptNetworkCall. apiRequest runs in Node, outside CORS, and routing the request to
 * observe it would put Playwright's interception between the browser and storage on the very
 * path under test.
 */
export function pageFetch(page: Pick<Page, 'evaluate'>): typeof fetch {
  return async (input, init) => {
    if (typeof input !== 'string')
      throw new TypeError('pageFetch takes a URL string, as uploadGarmentBytes passes')
    const body = init?.body
    if (!isBlob(body))
      throw new TypeError('pageFetch sends Blob bodies only, as the web app does')
    if (init?.signal)
      throw new TypeError('pageFetch cannot forward an abort signal into the page')
    const request: PageRequest = {
      url: input,
      method: init?.method ?? 'GET',
      headers: headerPairs(new Headers(init?.headers)),
      body: new Uint8Array(await body.arrayBuffer()),
      bodyType: body.type,
    }
    let answer: PageAnswer
    try {
      answer = await page.evaluate(sendFromPage, request)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(
        `The browser sent no ${request.method} to ${new URL(request.url).origin}, or got no answer it could read; a refused CORS preflight reads this way. ${reason}`
      )
    }
    return new Response(answer.body, {
      status: answer.status,
      statusText: answer.statusText,
      headers: answer.headers,
    })
  }
}

/** Header pairs; the playwright tsconfig has no DOM.Iterable lib, so no Headers.entries(). */
function headerPairs(headers: Headers): [string, string][] {
  const pairs: [string, string][] = []
  headers.forEach((value, name) => pairs.push([name, value]))
  return pairs
}

/** By shape: Node's Blob and a DOM Blob are different classes, so instanceof misleads. */
function isBlob(value: unknown): value is Blob {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === 'function' &&
    typeof (value as Blob).type === 'string'
  )
}

/** Runs in the page: serialized by Playwright, so it may use nothing from this module. */
async function sendFromPage(request: PageRequest): Promise<PageAnswer> {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: new Blob([request.body], { type: request.bodyType }),
    redirect: 'error',
  })
  return {
    status: response.status,
    statusText: response.statusText,
    // Inline: this function is serialized into the page, so headerPairs is out of reach.
    headers: (() => {
      const pairs: [string, string][] = []
      response.headers.forEach((value, name) => pairs.push([name, value]))
      return pairs
    })(),
    body: await response.text(),
  }
}
