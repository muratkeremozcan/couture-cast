/**
 * Story 5.1 decision 7: outbound URL construction and its host guard.
 *
 * The catalog is operator-managed with no admin console, so a `CommercePartner`
 * row is the only thing standing between an inserted `deep_link_template` and a
 * redirect this API hands to a user. Every rejection below is therefore a
 * defence against a bad or malicious catalog row rather than against a client:
 * a client cannot influence any input here.
 */

/** The literal token a `deep_link_template` must contain. */
export const CLICK_TOKEN_PLACEHOLDER = '{clickToken}'

export type AffiliateRedirectResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: AffiliateRedirectRejection }

export type AffiliateRedirectRejection =
  | 'missing_placeholder'
  | 'token_in_authority'
  | 'unparseable'
  | 'not_https'
  | 'has_userinfo'
  | 'host_not_allowed'

/**
 * Substitutes the token and validates the result, returning a reason rather than
 * throwing so the caller can log which rule a catalog row broke without leaking
 * the URL or the token into the response.
 *
 * The host rule is exact match or dot-suffix: `shop.example.com` matches
 * `example.com`, and `notexample.com` does not. Comparing after `new URL(...)`
 * is what makes that safe, because the parser has already lowercased the host
 * and converted any internationalized label to its punycode form, so a
 * homograph host cannot slip past a string compare.
 */
export function buildAffiliateRedirectUrl(
  deepLinkTemplate: string,
  allowedHost: string,
  clickToken: string
): AffiliateRedirectResult {
  if (!deepLinkTemplate.includes(CLICK_TOKEN_PLACEHOLDER)) {
    return { ok: false, reason: 'missing_placeholder' }
  }

  // Story 8.4: the verdict must not depend on the token. A placeholder in the
  // scheme, userinfo, host or port would let one minted token resolve to the
  // allowed host and another to a different one, so the weekly sweep's probe
  // and a real click could disagree.
  const authority = checkTokenIndependentAuthority(deepLinkTemplate)
  if (authority !== 'independent') {
    return { ok: false, reason: authority }
  }

  const substituted = deepLinkTemplate.replaceAll(CLICK_TOKEN_PLACEHOLDER, clickToken)

  let parsed: URL
  try {
    parsed = new URL(substituted)
  } catch {
    return { ok: false, reason: 'unparseable' }
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'not_https' }
  }

  // `https://user:pass@partner.test@evil.test/` and friends. A userinfo
  // component moves the real authority to the right of an `@` that a human
  // reviewing the catalog row will not notice.
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, reason: 'has_userinfo' }
  }

  const normalizedAllowedHost = allowedHost.trim().toLowerCase()
  const hostname = parsed.hostname.toLowerCase()
  const hostAllowed =
    normalizedAllowedHost.length > 0 &&
    (hostname === normalizedAllowedHost || hostname.endsWith(`.${normalizedAllowedHost}`))

  if (!hostAllowed) {
    return { ok: false, reason: 'host_not_allowed' }
  }

  return { ok: true, url: parsed.toString() }
}

const AUTHORITY_PROBES = ['authorityprobea', 'authorityprobeb'] as const

/** Schemes the URL parser gives an authority even without `//`, and reads `\` as `/` in. */
const SPECIAL_SCHEMES = new Set(['http', 'https', 'ws', 'wss', 'ftp', 'file'])

function authorityOf(template: string, probe: string): string | null {
  try {
    const url = new URL(template.replaceAll(CLICK_TOKEN_PLACEHOLDER, probe))
    return `${url.protocol}//${url.username}:${url.password}@${url.host}`
  } catch {
    return null
  }
}

/**
 * Where the scheme and authority end in the raw template, read the way the URL
 * parser reads them: tabs and newlines removed, outer whitespace and controls
 * trimmed, slashes after a special scheme skipped, `\` a path separator there.
 * Null when the text has no scheme, which only the parser can then judge.
 */
function authorityEndOf(template: string): number | null {
  const schemeEnd = template.search(/[:/?#\\]/)
  if (schemeEnd === -1 || template[schemeEnd] !== ':') return null
  const special = SPECIAL_SCHEMES.has(template.slice(0, schemeEnd).toLowerCase())
  let start = schemeEnd + 1
  if (special) {
    while (template[start] === '/' || template[start] === '\\') start += 1
  } else if (template.startsWith('//', start)) {
    start += 2
  } else {
    return start
  }
  const rest = template.slice(start).search(special ? /[/?#\\]/ : /[/?#]/)
  return rest === -1 ? template.length : start + rest
}

/** The URL parser's outer trim: every C0 control and the space, at both ends. */
function trimControlsAndSpaces(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && value.charCodeAt(start) <= 0x20) start += 1
  while (end > start && value.charCodeAt(end - 1) <= 0x20) end -= 1
  return value.slice(start, end)
}

/**
 * The placeholder must sit after the scheme and authority, judged two ways so
 * neither can be gamed alone. The text check catches a placeholder the probes
 * cannot parse but a minted token can (`%{clickToken}`, a port, an IPv6
 * literal); the probe check catches whatever the text check reads differently
 * from the parser. A template neither probe parses is `unparseable` for every
 * token, and one only a single probe parses depends on the token.
 */
function checkTokenIndependentAuthority(
  template: string
): 'independent' | 'token_in_authority' | 'unparseable' {
  const normalized = trimControlsAndSpaces(template.replace(/[\t\n\r]/g, ''))
  const authorityEnd = authorityEndOf(normalized)
  if (
    authorityEnd !== null &&
    normalized.indexOf(CLICK_TOKEN_PLACEHOLDER) < authorityEnd
  ) {
    return 'token_in_authority'
  }
  const [first, second] = AUTHORITY_PROBES.map((probe) => authorityOf(template, probe))
  if (first === null && second === null) return 'unparseable'
  return first === second ? 'independent' : 'token_in_authority'
}
