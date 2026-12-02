// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
// Story 8.4: the pure verdict and the run's logging. The SQL (one-transaction
// upsert, the gate in every catalog read) runs against PostgreSQL in
// integration/commerce-affiliate-validation.integration.spec.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { logInfo, logError } = vi.hoisted(() => ({ logInfo: vi.fn(), logError: vi.fn() }))
vi.mock('../../logger/pino.config.js', () => ({
  createBaseLogger: () => ({ child: () => ({ info: logInfo, error: logError }) }),
}))
import {
  AffiliateCatalogValidationService,
  CATALOG_VALIDATION_PROBE_TOKEN,
  evaluateCatalog,
  isUsableAllowedHost,
} from './affiliate-catalog-validation.service.js'
import { buildAffiliateRedirectUrl } from './affiliate-deep-link.js'
import { mintClickToken } from './commerce-click-token.js'
import type {
  CatalogHealthResult,
  CatalogValidationSnapshot,
  CatalogValidationOffer,
  CatalogValidationPartner,
  CommerceRepository,
} from './commerce.repository.js'

const HOST = 'partner.couturecast.test'
const VALID = `https://${HOST}/shop?cc={clickToken}`

function partner(id: string, allowedHost = HOST): CatalogValidationPartner {
  return { id, allowed_host: allowedHost }
}

function offer(id: string, partnerId: string, template = VALID): CatalogValidationOffer {
  return { id, partner_id: partnerId, deep_link_template: template }
}

/** The verdict fields; the read inputs that ride along are asserted in 8.4-UNIT-014. */
function verdicts(offers: CatalogHealthResult['offers']) {
  return offers.map(({ offerId, available, failureReason }) => ({
    offerId,
    available,
    failureReason,
  }))
}

function partnerVerdicts(partners: CatalogHealthResult['partners']) {
  return partners.map(
    ({ partnerId, available, failureReason, entriesChecked, entriesFailed }) => ({
      partnerId,
      available,
      failureReason,
      entriesChecked,
      entriesFailed,
    })
  )
}

describe('8.4 evaluateCatalog', () => {
  it('8.4-UNIT-001 marks a clean catalog available, entries and partner', () => {
    const result = evaluateCatalog({
      partners: [partner('p1')],
      offers: [
        offer('o-exact', 'p1'),
        offer('o-sub', 'p1', `https://shop.${HOST}/item?t={clickToken}`),
      ],
    })

    expect(verdicts(result.offers)).toEqual([
      { offerId: 'o-exact', available: true, failureReason: null },
      { offerId: 'o-sub', available: true, failureReason: null },
    ])
    expect(partnerVerdicts(result.partners)).toEqual([
      {
        partnerId: 'p1',
        available: true,
        failureReason: null,
        entriesChecked: 2,
        entriesFailed: 0,
      },
    ])
  })

  const entryCases = [
    {
      name: 'no placeholder',
      template: `https://${HOST}/shop`,
      reason: 'missing_placeholder',
    },
    { name: 'unparseable', template: 'shop?cc={clickToken}', reason: 'unparseable' },
    {
      name: 'plain http',
      template: `http://${HOST}/?cc={clickToken}`,
      reason: 'not_https',
    },
    {
      name: 'userinfo',
      template: `https://a:b@${HOST}/?cc={clickToken}`,
      reason: 'has_userinfo',
    },
    {
      name: 'the token in the host',
      template: `https://{clickToken}.${HOST}/?cc=1`,
      reason: 'token_in_authority',
    },
    {
      name: 'the token in the userinfo',
      template: `https://{clickToken}@${HOST}/`,
      reason: 'token_in_authority',
    },
    {
      name: 'a look-alike host that only ends with the allowed host',
      template: `https://not${HOST}/?cc={clickToken}`,
      reason: 'host_not_allowed',
    },
    {
      name: 'a foreign host carrying the allowed host as a subdomain',
      template: `https://${HOST}.evil.test/?cc={clickToken}`,
      reason: 'host_not_allowed',
    },
  ] as const

  for (const { name, template, reason } of entryCases) {
    it(`8.4-UNIT-002 marks an entry with ${name} unavailable with reason ${reason} and keeps a healthy sibling and the partner available`, () => {
      const result = evaluateCatalog({
        partners: [partner('p1')],
        offers: [offer('o-bad', 'p1', template), offer('o-good', 'p1')],
      })

      expect(verdicts(result.offers)).toEqual([
        { offerId: 'o-bad', available: false, failureReason: reason },
        { offerId: 'o-good', available: true, failureReason: null },
      ])
      expect(partnerVerdicts(result.partners)[0]).toEqual({
        partnerId: 'p1',
        available: true,
        failureReason: null,
        entriesChecked: 2,
        entriesFailed: 1,
      })
    })
  }

  it('8.4-UNIT-003 agrees with the click-time validator on every entry (one rule, no copy)', () => {
    const templates = [
      VALID,
      `https://shop.${HOST}/?x={clickToken}&y={clickToken}`,
      `https://${HOST.toUpperCase()}/?cc={clickToken}`,
      ...entryCases.map((entry) => entry.template),
    ]
    const result = evaluateCatalog({
      partners: [partner('p1')],
      offers: templates.map((template, index) => offer(`o${index}`, 'p1', template)),
    })

    templates.forEach((template, index) => {
      const perRequest = buildAffiliateRedirectUrl(
        template,
        HOST,
        CATALOG_VALIDATION_PROBE_TOKEN
      )
      expect(verdicts(result.offers)[index]).toEqual({
        offerId: `o${index}`,
        available: perRequest.ok,
        failureReason: perRequest.ok ? null : perRequest.reason,
      })
    })
  })

  it('8.4-UNIT-003b agrees with real minted tokens, not only the sweep probe', () => {
    // A synthetic key, never the configured secret: the claim is that the
    // verdict cannot depend on WHICH token is substituted.
    const key = 'synthetic-test-key-for-parity-only-000'
    // CodeRabbit's counterexample: this click id mints a token that starts with
    // `6a`, so `%{clickToken}` decodes to a valid label under the allowed host.
    const sixA = mintClickToken('synthetic-click-6a-1630', key)
    expect(sixA.startsWith('6a')).toBe(true)
    const tokens = [
      sixA,
      ...Array.from({ length: 200 }, (_, index) =>
        mintClickToken(`synthetic-click-${index}`, key)
      ),
    ]
    const templates = [
      VALID,
      `https://shop.${HOST}/p/{clickToken}`,
      `https://{clickToken}.${HOST}/`,
      `https://{clickToken}@${HOST}/`,
      `https://x{clickToken}x.evil.test/?h=${HOST}`,
      `https://${HOST}/#{clickToken}`,
      `https://%{clickToken}.${HOST}/`,
      `https://${HOST}:{clickToken}/`,
      'https://[::{clickToken}]/',
      `https:{clickToken}.${HOST}/`,
      `https:\\{clickToken}.${HOST}/`,
      `  https://{clickToken}.${HOST}/`,
    ]
    const verdicts = evaluateCatalog({
      partners: [partner('p1')],
      offers: templates.map((template, index) => offer(`o${index}`, 'p1', template)),
    }).offers

    templates.forEach((template, index) => {
      for (const token of tokens) {
        const minted = buildAffiliateRedirectUrl(template, HOST, token)
        expect(minted.ok, `${template} with a minted token`).toBe(
          verdicts[index]?.available
        )
        // The same reason too, so the health row names what a click would hit.
        expect(minted.ok ? null : minted.reason, `${template} reason`).toBe(
          verdicts[index]?.failureReason
        )
      }
    })
  })

  it('8.4-UNIT-004 keeps a partner available when every active entry failed: each entry hides itself', () => {
    const result = evaluateCatalog({
      partners: [partner('p1')],
      offers: [
        offer('o-a', 'p1', `http://${HOST}/?cc={clickToken}`),
        offer('o-b', 'p1', `https://${HOST}/`),
        offer('o-good', 'p1'),
      ],
    })

    // The partner verdict is about the partner row alone, so it cannot go stale
    // when another row changes; the counts still describe the run.
    expect(partnerVerdicts(result.partners)[0]).toEqual({
      partnerId: 'p1',
      available: true,
      failureReason: null,
      entriesChecked: 3,
      entriesFailed: 2,
    })
    expect(
      result.offers.filter((entry) => !entry.available).map((entry) => entry.offerId)
    ).toEqual(['o-a', 'o-b'])
  })

  it('8.4-UNIT-005 keeps a partner with no entries available with zero counts', () => {
    const result = evaluateCatalog({ partners: [partner('p-empty')], offers: [] })

    expect(partnerVerdicts(result.partners)).toEqual([
      {
        partnerId: 'p-empty',
        available: true,
        failureReason: null,
        entriesChecked: 0,
        entriesFailed: 0,
      },
    ])
  })

  it('8.4-UNIT-014 carries the exact inputs each verdict was computed from, so a stale write can be refused', () => {
    const template = `https://${HOST}/edited?cc={clickToken}`
    const result = evaluateCatalog({
      partners: [partner('p1', ` ${HOST} `)],
      offers: [offer('o1', 'p1', template)],
    })

    expect(result.offers[0]).toMatchObject({
      deepLinkTemplate: template,
      allowedHost: ` ${HOST} `,
    })
    expect(result.partners[0]).toMatchObject({ allowedHost: ` ${HOST} ` })
  })

  const badHosts = [
    '',
    '   ',
    `https://${HOST}`,
    `${HOST}:443`,
    `${HOST}/shop`,
    `user@${HOST}`,
    'partner couturecast.test',
    'bücher.example',
  ]

  for (const allowedHost of badHosts) {
    it(`8.4-UNIT-006 marks a partner with allowed_host ${JSON.stringify(allowedHost)} invalid_allowed_host and every entry unavailable`, () => {
      const result = evaluateCatalog({
        partners: [partner('p1', allowedHost)],
        offers: [offer('o1', 'p1')],
      })

      expect(result.partners[0]).toMatchObject({
        partnerId: 'p1',
        available: false,
        failureReason: 'invalid_allowed_host',
      })
      expect(result.offers[0]).toMatchObject({ offerId: 'o1', available: false })
    })
  }

  it('8.4-UNIT-007 accepts a bare host regardless of case and surrounding space', () => {
    expect(isUsableAllowedHost(` ${HOST.toUpperCase()} `)).toBe(true)
    expect(isUsableAllowedHost('xn--bcher-kva.example')).toBe(true)
  })

  it('8.4-UNIT-008 isolates partners: one broken partner never touches another', () => {
    const result = evaluateCatalog({
      partners: [partner('p-bad', ''), partner('p-good')],
      offers: [offer('o-bad', 'p-bad'), offer('o-good', 'p-good')],
    })

    expect(result.partners.map((entry) => [entry.partnerId, entry.available])).toEqual([
      ['p-bad', false],
      ['p-good', true],
    ])
    expect(result.offers.map((entry) => [entry.offerId, entry.available])).toEqual([
      ['o-bad', false],
      ['o-good', true],
    ])
  })

  it('8.4-UNIT-009 marks an offer whose partner row is missing from the snapshot unavailable', () => {
    const result = evaluateCatalog({
      partners: [],
      offers: [offer('o-orphan', 'p-gone')],
    })

    expect(verdicts(result.offers)).toEqual([
      { offerId: 'o-orphan', available: false, failureReason: 'host_not_allowed' },
    ])
  })
})

describe('8.4 AffiliateCatalogValidationService.validateCatalog', () => {
  const SECRET_PATH = 'secret-campaign-path'
  const repository = {
    listCatalogForValidation: vi.fn<() => Promise<CatalogValidationSnapshot>>(),
    saveCatalogHealth: vi.fn<(result: CatalogHealthResult) => Promise<void>>(),
  }
  const service = new AffiliateCatalogValidationService(
    repository as unknown as CommerceRepository
  )

  beforeEach(() => {
    vi.clearAllMocks()
    repository.listCatalogForValidation.mockResolvedValue({
      partners: [partner('p1'), partner('p2', '')],
      offers: [
        offer('o-good', 'p1', `https://${HOST}/${SECRET_PATH}?cc={clickToken}`),
        offer('o-bad', 'p1', `http://${HOST}/${SECRET_PATH}?cc={clickToken}`),
        offer('o-p2', 'p2', `https://${HOST}/${SECRET_PATH}?cc={clickToken}`),
      ],
    })
    repository.saveCatalogHealth.mockResolvedValue(undefined)
  })

  it('8.4-UNIT-010 saves the evaluated result once and returns the counts', async () => {
    const summary = await service.validateCatalog()

    expect(repository.saveCatalogHealth).toHaveBeenCalledTimes(1)
    const snapshot = await repository.listCatalogForValidation()
    expect(repository.saveCatalogHealth).toHaveBeenCalledWith(evaluateCatalog(snapshot))
    expect(summary).toEqual({
      partnersChecked: 2,
      partnersUnavailable: 1,
      offersChecked: 3,
      offersUnavailable: 2,
    })
  })

  it('8.4-UNIT-011 logs one affiliate_catalog_validated line with ids and reasons, never a template, URL or token', async () => {
    await service.validateCatalog()

    expect(logInfo).toHaveBeenCalledTimes(1)
    const [payload, event] = (logInfo.mock.calls[0] ?? []) as [unknown, unknown]
    expect(event).toBe('affiliate_catalog_validated')
    expect(payload).toMatchObject({
      unavailableOffers: expect.arrayContaining([
        { offerId: 'o-bad', failureReason: 'not_https' },
      ]) as unknown,
      unavailablePartners: [{ partnerId: 'p2', failureReason: 'invalid_allowed_host' }],
    })
    const serialized = JSON.stringify(payload)
    expect(serialized).not.toContain(SECRET_PATH)
    expect(serialized).not.toContain(HOST)
    expect(serialized).not.toContain('{clickToken}')
    expect(serialized).not.toContain(CATALOG_VALIDATION_PROBE_TOKEN)
  })

  it('8.4-UNIT-012 rejects to its caller when the save fails, logging no success line (the hosted loop logs the failure)', async () => {
    const failure = new Error('write failed')
    repository.saveCatalogHealth.mockRejectedValue(failure)

    await expect(service.validateCatalog()).rejects.toBe(failure)
    expect(logInfo).not.toHaveBeenCalled()
  })

  it('8.4-UNIT-013 saves nothing when the catalog read fails', async () => {
    repository.listCatalogForValidation.mockRejectedValue(new Error('read failed'))

    await expect(service.validateCatalog()).rejects.toThrow('read failed')
    expect(repository.saveCatalogHealth).not.toHaveBeenCalled()
  })
})
