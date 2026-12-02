// Learning path Step 33: Affiliate "Shop this look" CTA.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-33-affiliate-shop-this-look-cta
// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
import { describe, expect, it } from 'vitest'
import { buildAffiliateRedirectUrl } from './affiliate-deep-link.js'
import { mintClickToken } from './commerce-click-token.js'

const ALLOWED_HOST = 'partner.couturecast.test'
const TOKEN = 'AbC-123_xyz'
/**
 * A real minted token that starts with `6a`, made at runtime from a synthetic
 * key so no token-shaped literal sits in the source for secret scanners.
 */
const SIX_A_MINTED_TOKEN = mintClickToken(
  'synthetic-click-6a-1630',
  'synthetic-test-key-for-parity-only-000'
)

describe('buildAffiliateRedirectUrl', () => {
  it('substitutes the token and returns an absolute https URL', () => {
    const result = buildAffiliateRedirectUrl(
      `https://${ALLOWED_HOST}/shop?cc={clickToken}`,
      ALLOWED_HOST,
      TOKEN
    )

    expect(result).toEqual({
      ok: true,
      url: `https://${ALLOWED_HOST}/shop?cc=${TOKEN}`,
    })
  })

  it('substitutes every occurrence of the placeholder', () => {
    const result = buildAffiliateRedirectUrl(
      `https://${ALLOWED_HOST}/{clickToken}/shop?cc={clickToken}`,
      ALLOWED_HOST,
      TOKEN
    )

    expect(result).toEqual({
      ok: true,
      url: `https://${ALLOWED_HOST}/${TOKEN}/shop?cc=${TOKEN}`,
    })
  })

  describe('host matching', () => {
    it.each([
      { name: 'an exact host', host: ALLOWED_HOST },
      { name: 'a dot-suffix subdomain', host: `shop.${ALLOWED_HOST}` },
      { name: 'a deeper dot-suffix subdomain', host: `eu.shop.${ALLOWED_HOST}` },
      {
        name: 'an uppercased host, which URL parsing normalizes',
        host: ALLOWED_HOST.toUpperCase(),
      },
    ])('accepts $name', ({ host }) => {
      const result = buildAffiliateRedirectUrl(
        `https://${host}/shop?cc={clickToken}`,
        ALLOWED_HOST,
        TOKEN
      )

      expect(result.ok).toBe(true)
    })

    it.each([
      {
        name: 'a host that merely ends with the allowed string',
        host: `not${ALLOWED_HOST}`,
      },
      { name: 'an unrelated host', host: 'evil.test' },
      {
        name: 'the allowed host as a subdomain of an attacker host',
        host: `${ALLOWED_HOST}.evil.test`,
      },
      { name: 'a bare prefix of the allowed host', host: 'couturecast.test' },
    ])('rejects $name', ({ host }) => {
      const result = buildAffiliateRedirectUrl(
        `https://${host}/shop?cc={clickToken}`,
        ALLOWED_HOST,
        TOKEN
      )

      expect(result).toEqual({ ok: false, reason: 'host_not_allowed' })
    })

    it('rejects everything when the partner has a blank allowed host', () => {
      const result = buildAffiliateRedirectUrl(
        `https://${ALLOWED_HOST}/shop?cc={clickToken}`,
        '   ',
        TOKEN
      )

      expect(result).toEqual({ ok: false, reason: 'host_not_allowed' })
    })
  })

  describe('rejections', () => {
    it.each([
      {
        name: 'a template with no {clickToken} placeholder',
        template: `https://${ALLOWED_HOST}/shop`,
        reason: 'missing_placeholder',
      },
      {
        name: 'a template that is not a URL at all',
        template: 'not a url {clickToken}',
        reason: 'unparseable',
      },
      {
        name: 'a relative template',
        template: '/shop?cc={clickToken}',
        reason: 'unparseable',
      },
      {
        name: 'plain http',
        template: `http://${ALLOWED_HOST}/shop?cc={clickToken}`,
        reason: 'not_https',
      },
      {
        name: 'a non-web scheme',
        template: 'javascript:void(0)#{clickToken}',
        reason: 'not_https',
      },
      {
        name: 'a username in the authority',
        template: `https://someone@${ALLOWED_HOST}/shop?cc={clickToken}`,
        reason: 'has_userinfo',
      },
      {
        name: 'a username and password that move the real authority right of an @',
        template: `https://${ALLOWED_HOST}:x@evil.test/shop?cc={clickToken}`,
        reason: 'has_userinfo',
      },
    ])('rejects $name', ({ template, reason }) => {
      expect(buildAffiliateRedirectUrl(template, ALLOWED_HOST, TOKEN)).toEqual({
        ok: false,
        reason,
      })
    })
  })

  /*
   * Story 8.4: the verdict must not depend on the token, or the weekly sweep's
   * probe and a real minted token could disagree about the same row.
   */
  describe('8.4 the token never shapes the authority', () => {
    it.each([
      {
        name: 'the token as a subdomain of the allowed host',
        template: `https://{clickToken}.${ALLOWED_HOST}/shop`,
      },
      {
        name: 'the token as the userinfo',
        template: `https://{clickToken}@${ALLOWED_HOST}/shop`,
      },
      {
        name: 'the token as a label of a foreign host',
        template: 'https://evil.test.{clickToken}/shop',
      },
      {
        name: 'the token as the scheme',
        template: '{clickToken}://partner.couturecast.test/shop',
      },
      {
        name: 'a percent sign before the token in the host',
        template: `https://%{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token inside an IPv6 literal',
        template: 'https://[::{clickToken}]/',
      },
      {
        name: 'the token as a whole IPv6 literal',
        template: 'https://[{clickToken}]/',
      },
      {
        name: 'the token as the host of https: with no slashes',
        template: `https:{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token as the host of https: with one slash',
        template: `https:/{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token as the host after backslashes',
        template: `https:\\\\{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token as the host after a slash and a backslash',
        template: `https:/\\{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token as the host behind leading spaces',
        template: `   https://{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token as the host behind leading control characters',
        template: `\u0001\u001f https://{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token as the host behind a tab inside the scheme',
        template: `ht\ttps://{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token as the host of an upper-case scheme',
        template: `HTTPS://{clickToken}.${ALLOWED_HOST}/`,
      },
      {
        name: 'the token in the authority of a non-special scheme',
        template: 'foo://{clickToken}.example.test/',
      },
    ])('8.4-UNIT-040 rejects $name as token_in_authority', ({ template }) => {
      expect(buildAffiliateRedirectUrl(template, ALLOWED_HOST, TOKEN)).toEqual({
        ok: false,
        reason: 'token_in_authority',
      })
    })

    it('8.4-UNIT-041 reports missing_placeholder before token_in_authority', () => {
      expect(
        buildAffiliateRedirectUrl(`https://${ALLOWED_HOST}/shop`, ALLOWED_HOST, TOKEN)
      ).toEqual({ ok: false, reason: 'missing_placeholder' })
    })

    it('8.4-UNIT-042 rejects a token in the port as token_in_authority, though a numeric token parses', () => {
      const template = `https://${ALLOWED_HOST}:{clickToken}/`
      // The parser alone would accept this token: the text check must catch it.
      expect(new URL(template.replace('{clickToken}', '8443')).host).toBe(
        `${ALLOWED_HOST}:8443`
      )
      for (const token of [TOKEN, '8443']) {
        expect(buildAffiliateRedirectUrl(template, ALLOWED_HOST, token)).toEqual({
          ok: false,
          reason: 'token_in_authority',
        })
      }
    })

    it('8.4-UNIT-044 rejects the percent-host template for a minted token that decodes to an allowed host', () => {
      // CodeRabbit's case: a real minted token that starts with `6a` turns
      // `%{clickToken}` into `%6a`, which the parser decodes to `j`, so this one
      // token lands under the allowed host while the sweep's probes cannot parse.
      const template = `https://%{clickToken}.${ALLOWED_HOST}/`
      const mintedToken = SIX_A_MINTED_TOKEN
      expect(mintedToken.startsWith('6a')).toBe(true)
      expect(
        new URL(template.replace('{clickToken}', mintedToken)).hostname.endsWith(
          `.${ALLOWED_HOST}`
        )
      ).toBe(true)

      for (const token of [mintedToken, 'catalogValidationProbe']) {
        expect(buildAffiliateRedirectUrl(template, ALLOWED_HOST, token)).toEqual({
          ok: false,
          reason: 'token_in_authority',
        })
      }
    })

    it.each([
      { name: 'a space in the host', template: 'https://exa mple.test/{clickToken}' },
      { name: 'no scheme at all', template: 'not a url {clickToken}' },
    ])(
      '8.4-UNIT-045 reports $name as unparseable for every token, when neither probe parses',
      ({ template }) => {
        for (const token of [TOKEN, SIX_A_MINTED_TOKEN]) {
          expect(buildAffiliateRedirectUrl(template, ALLOWED_HOST, token)).toEqual({
            ok: false,
            reason: 'unparseable',
          })
        }
      }
    )

    it.each([
      { name: 'the path', template: `https://${ALLOWED_HOST}/p/{clickToken}` },
      { name: 'the query', template: `https://${ALLOWED_HOST}/shop?cc={clickToken}` },
      { name: 'the fragment', template: `https://${ALLOWED_HOST}/shop#{clickToken}` },
      {
        name: 'the path right after the host',
        template: `https://${ALLOWED_HOST}/{clickToken}`,
      },
      {
        name: 'the path after a backslash, which https reads as a slash',
        template: `https://${ALLOWED_HOST}\\{clickToken}`,
      },
      {
        name: 'the query right after the host',
        template: `https://${ALLOWED_HOST}?{clickToken}`,
      },
      {
        name: 'the path behind leading spaces',
        template: `  https://${ALLOWED_HOST}/p/{clickToken}`,
      },
    ])('8.4-UNIT-043 accepts the token in $name', ({ template }) => {
      const result = buildAffiliateRedirectUrl(template, ALLOWED_HOST, TOKEN)
      expect(result.ok).toBe(true)
    })
  })

  it('compares after IDN normalization rather than on the raw string', () => {
    // `xn--` punycode is what `new URL(...)` produces for a unicode label, so a
    // homograph host cannot pass a naive string compare against the ASCII form.
    const result = buildAffiliateRedirectUrl(
      'https://pärtner.couturecast.test/shop?cc={clickToken}',
      ALLOWED_HOST,
      TOKEN
    )

    expect(result).toEqual({ ok: false, reason: 'host_not_allowed' })
  })
})
