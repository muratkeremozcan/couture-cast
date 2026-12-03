// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c follow-up: a response shaped like expo/fetch's FetchResponse (expo
// src/winter/fetch/FetchResponse.ts), which SDK 56's global fetch returns. It has the Response
// members a client reads and is not an instance of the global Response class, so a spec that
// answers through it fails wherever code still tests `instanceof Response`.
export class ExpoFetchLikeResponse {
  constructor(private readonly inner: Response) {}
  get status() {
    return this.inner.status
  }
  get ok() {
    return this.inner.ok
  }
  get statusText() {
    return this.inner.statusText
  }
  get headers() {
    return this.inner.headers
  }
  get url() {
    return this.inner.url
  }
  get bodyUsed() {
    return this.inner.bodyUsed
  }
  get body() {
    return this.inner.body
  }
  json(): Promise<unknown> {
    return this.inner.json()
  }
  text() {
    return this.inner.text()
  }
  arrayBuffer() {
    return this.inner.arrayBuffer()
  }
  blob() {
    return this.inner.blob()
  }
  formData() {
    return this.inner.formData()
  }
  clone() {
    return new ExpoFetchLikeResponse(this.inner.clone())
  }
}

/** One answer as SDK 56's global fetch would hand it over. */
export function expoFetchResponse(response: Response): Response {
  return new ExpoFetchLikeResponse(response) as unknown as Response
}

/** A fetch that answers like SDK 56's global expo/fetch, wrapping `fetchImpl`'s responses. */
export function expoFetch(fetchImpl: typeof fetch): typeof fetch {
  return (async (...args: Parameters<typeof fetch>) =>
    expoFetchResponse(await fetchImpl(...args))) as typeof fetch
}
