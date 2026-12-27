/**
 * Prisma's `mode: 'insensitive'` compiles to ILIKE and passes the value through unescaped, so `_` and
 * `%` in it match other text. These helpers keep a value literal.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[%_\\]/g, '\\$&')
}

/**
 * Matches one address, ignoring case. Every case-insensitive account lookup goes through here:
 * unescaped, `ann_lee@…` also finds `annxlee@…`, which is someone else's account.
 */
export function sameAddress(email: string) {
  return { equals: escapeLikePattern(email), mode: 'insensitive' as const }
}
