// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// The save proof compares the saved PNG with the card the member approved. A development fixture
// build names that card in the preview's test id; a Release build keeps the plain id every member
// gets (share-card-native-fixture.native.ts), so the upgrade journey, which saves on a Release
// build, had no digest to compare with. The owned API prepares each card and returns its digest,
// so it records the last one here.
import fs from 'node:fs'
import http from 'node:http'

export const PREPARE_ROUTE = '/api/v1/share-cards/prepare'
export const PREPARED_CARD_FILE = 'prepared-share-card.json'
const DIGEST = /^[a-f0-9]{64}$/

function digestOf(chunk) {
  try {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk ?? '')
    const digest = JSON.parse(text)?.data?.sha256
    return DIGEST.test(digest) ? digest : null
  } catch {
    return null
  }
}

/** Records the digest of every card this process prepares to `file`; returns what removes it. */
export function recordPreparedCards({ file, Server = http.Server } = {}) {
  const emit = Server.prototype.emit
  Server.prototype.emit = function (event, ...args) {
    const [request, response] = args
    if (
      event === 'request' &&
      request.method === 'POST' &&
      String(request.url).split('?')[0] === PREPARE_ROUTE
    ) {
      const end = response.end
      response.end = function (chunk, ...rest) {
        const digest = response.statusCode < 300 ? digestOf(chunk) : null
        // Written before the app can draw the preview, so the record is never behind the screen.
        if (digest)
          fs.writeFileSync(file, JSON.stringify({ sha256: digest }), { mode: 0o600 })
        return end.call(this, chunk, ...rest)
      }
    }
    return emit.call(this, event, ...args)
  }
  return () => {
    Server.prototype.emit = emit
  }
}

/** The card a Release build shows: its plain loaded preview, and the last card prepared for it. */
export function releaseApprovedDigest(hierarchy, readRecord) {
  if (!/share-card-preview-loaded(?![\w-])/.test(hierarchy)) return undefined
  const digest = readRecord()?.sha256
  return DIGEST.test(digest) ? digest : undefined
}
