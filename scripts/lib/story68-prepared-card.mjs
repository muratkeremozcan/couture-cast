// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// The save proof compares the saved PNG with the card the member approved. A development fixture
// build names that card in the preview's test id; a Release build keeps the plain id every member
// gets (share-card-native-fixture.native.ts), so the upgrade journey, which saves on a Release
// build, had no digest to compare with. The cards the API prepared do not answer that either: the
// app can reuse an earlier preview or drop a late answer. Only the app knows what it shows, and it
// says so once, when Save names the digest of the card on screen (share-card-composer.tsx,
// `expectedSha256`). The owned API records those.
import fs from 'node:fs'
import http from 'node:http'

export const PREPARE_ROUTE = '/api/v1/share-cards/prepare'
export const SAVED_CARDS_FILE = 'saved-share-cards.json'
const DIGEST = /^[a-f0-9]{64}$/

function parsed(chunks) {
  try {
    return JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString())
  } catch {
    return null
  }
}

/** The saves recorded in `file`, each `{ kind, sha256 }`; none when there is no file yet. */
export const readSavedCards = (file) =>
  fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []

/** Records every card a Save names and this process authorizes; returns what removes it. */
export function recordSavedCards({ file, Server = http.Server } = {}) {
  const emit = Server.prototype.emit
  Server.prototype.emit = function (event, ...args) {
    const [request, response] = args
    if (
      event === 'request' &&
      request.method === 'POST' &&
      String(request.url).split('?')[0] === PREPARE_ROUTE
    ) {
      // The body is copied as the API's own parser reads it, so its stream is never touched.
      const body = []
      const requestEmit = request.emit
      request.emit = function (name, ...values) {
        if (name === 'data') body.push(values[0])
        return requestEmit.call(this, name, ...values)
      }
      const end = response.end
      response.end = function (chunk, ...rest) {
        const input = parsed(body)
        const digest = input?.expectedSha256
        if (
          input?.purpose === 'save' &&
          response.statusCode < 300 &&
          DIGEST.test(digest) &&
          parsed([chunk ?? ''])?.data?.sha256 === digest
        )
          // Written before the app can save, so the record is never behind the image.
          fs.writeFileSync(
            file,
            JSON.stringify([
              ...readSavedCards(file),
              { kind: input.source?.kind, sha256: digest },
            ]),
            { mode: 0o600 }
          )
        return end.call(this, chunk, ...rest)
      }
    }
    return emit.call(this, event, ...args)
  }
  return () => {
    Server.prototype.emit = emit
  }
}

/** Whether a Release build shows a loaded preview, which keeps the plain id. */
export const releasePreviewLoaded = (hierarchy) =>
  /share-card-preview-loaded(?![\w-])/.test(hierarchy)

/**
 * The digest of the card the app showed when it saved. Refused when that is not known: no save,
 * more than one card, or a community card, whose face covers are drawn on the device while Save
 * still names the original.
 */
export function releaseSavedDigest(cards) {
  const digests = new Set(cards.map(({ sha256 }) => sha256))
  if (digests.size !== 1 || cards.some(({ kind }) => kind !== 'outfit'))
    throw new Error('release_card_identity_unknown')
  return cards[0].sha256
}
