import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { requireAnalyticsIdSecret } from '../telemetry/telemetry.service'

export function digest(bytes: Buffer | string) {
  return createHash('sha256').update(bytes).digest('hex')
}

/** One key per kind of review, so a token of one kind never verifies as another. */
export function reviewSigningKey(namespace: string) {
  return createHmac('sha256', requireAnalyticsIdSecret()).update(namespace).digest()
}

function signature(key: Buffer, userId: string, payload: string) {
  return createHmac('sha256', key)
    .update(JSON.stringify([userId, payload]))
    .digest()
}

/** Signs a reviewed item for one account. */
export function issueReviewToken(key: Buffer, userId: string, grant: object) {
  const payload = Buffer.from(JSON.stringify(grant)).toString('base64url')
  return `${payload}.${signature(key, userId, payload).toString('base64url')}`
}

/** The signed grant, or null when the token is altered or belongs to another account. */
export function readReviewToken<T extends object>(
  key: Buffer,
  userId: string,
  token: string
): T | null {
  const [payload, tag, extra] = token.split('.')
  if (!payload || !tag || extra !== undefined) return null
  const provided = Buffer.from(tag, 'base64url')
  const expected = signature(key, userId, payload)
  if (
    tag !== provided.toString('base64url') ||
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  )
    return null
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as T
}
