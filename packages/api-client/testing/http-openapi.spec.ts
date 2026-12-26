// Learning path Step 14: Author public REST contracts in shared Zod modules.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-14-author-public-rest-contracts-in-shared-zod-modules
// Learning path Step 15: Validate, generate, and consume the canonical contract.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-15-validate-generate-and-consume-the-canonical-contract
// Step 15 step 5 owner: searchable owner anchor
// Step 80 covers bearer authorization and cache headers on look ideas.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-80-ai-written-look-ideas
// Learning path Step 81: Photo AI consent and processor approval.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-81-photo-ai-consent-and-processor-approval
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import SwaggerParser from '@apidevtools/swagger-parser'
import { expect, test } from 'vitest'
import {
  generateHttpOpenApiDocument,
  HTTP_OPENAPI_OUTPUT_FILENAME,
} from '../src/contracts/http/openapi'

// Story 0.9 Task 2 step 6 owner:
// prove here that the generated document is valid OpenAPI and contains the initial migrated slice.
// SDK generation reads this document, so broken registration or invalid schema
// output has to fail here, before the spec is reused elsewhere.
test('writes a valid HTTP OpenAPI document for the initial contract slice', async () => {
  const outputDir = mkdtempSync(join(tmpdir(), 'couture-http-openapi-'))

  try {
    const spec = generateHttpOpenApiDocument()
    const outputPath = join(outputDir, HTTP_OPENAPI_OUTPUT_FILENAME)
    writeFileSync(outputPath, JSON.stringify(spec, null, 2))

    const savedSpec = JSON.parse(readFileSync(outputPath, 'utf8')) as typeof spec

    await SwaggerParser.validate(
      savedSpec as unknown as Parameters<typeof SwaggerParser.validate>[0]
    )

    expect(savedSpec.openapi).toBe('3.1.0')
    expect(savedSpec.paths).toBeDefined()

    const paths = savedSpec.paths
    if (!paths) {
      throw new Error('Expected generated OpenAPI spec to contain paths')
    }

    expect(paths['/api/health']).toBeDefined()
    // Story 8.1: signup needs a verified bearer; the unauthenticated route is gone.
    expect(paths['/api/v1/auth/signup']).toBeUndefined()
    expect(paths['/api/v1/auth/signup/federated']?.post?.summary).toBe(
      'Create the account for a verified identity'
    )
    expect(paths['/api/v1/auth/signup/federated']?.post?.security).toEqual([
      { bearerAuth: [] },
    ])
    expect(paths['/api/v1/auth/signup/federated']?.post?.responses?.['201']).toBeDefined()
    expect(paths['/api/v1/auth/guardian-consent']).toBeDefined()
    expect(paths['/api/v1/guardian/invitations']).toBeDefined()
    expect(paths['/api/v1/guardian/accept']).toBeDefined()
    expect(paths['/api/v1/health/queues']).toBeDefined()
    expect(paths['/api/v1/events/poll']).toBeDefined()
    expect(paths['/api/v1/events/poll']?.get?.security).toEqual([{ bearerAuth: [] }])
    expect(paths['/api/v1/events/poll']?.get?.responses?.['401']).toBeDefined()
    expect(paths['/api/v1/events/poll']?.get?.responses?.['403']).toBeDefined()
    expect(paths['/api/v1/moderation/actions']).toBeDefined()
    expect(paths['/api/v1/user/profile']).toBeDefined()
    expect(paths['/api/v1/locations']).toBeDefined()
    expect(paths['/api/v1/locations/{locationId}']).toBeDefined()
    expect(paths['/api/v1/locations/{locationId}/primary']).toBeDefined()
    expect(paths['/api/v1/alerts/preferences']).toBeDefined()
    expect(paths['/api/v1/alerts/rules']).toBeDefined()
  } finally {
    rmSync(outputDir, { recursive: true, force: true })
  }
})

test('keeps the checked-in canonical HTTP OpenAPI document in sync with the builder output', () => {
  const spec = generateHttpOpenApiDocument()
  const checkedInSpec = JSON.parse(
    readFileSync(join(process.cwd(), 'docs', HTTP_OPENAPI_OUTPUT_FILENAME), 'utf8')
  ) as typeof spec

  expect(checkedInSpec).toEqual(spec)
})

test('publishes bearer authorization and private caching for every look ideas response', () => {
  const document = generateHttpOpenApiDocument()
  const operation = document.paths?.['/api/v1/personalization/look-ideas']?.post
  expect(operation?.security).toEqual([{ bearerAuth: [] }])
  const responses = operation?.responses ?? {}
  expect(Object.keys(responses)).toEqual(['200', '400', '401', '403', '503'])
  for (const response of Object.values(responses)) {
    expect(response).toMatchObject({
      headers: {
        'Cache-Control': { schema: { type: 'string', enum: ['private, no-store'] } },
      },
    })
  }
  expect(document.components?.schemas?.LookIdeasResponse).toMatchObject({
    properties: {
      data: { type: ['array', 'null'], minItems: 3, maxItems: 3 },
    },
  })
})

test('publishes private caching, bearer authorization and disabled policy for photo AI consent', () => {
  const document = generateHttpOpenApiDocument()
  const operations = [
    [
      document.paths?.['/api/v1/privacy/photo-ai-consent']?.get,
      ['200', '401', '403', '503'],
    ],
    [
      document.paths?.['/api/v1/privacy/photo-ai-consent/revoke']?.post,
      ['200', '400', '401', '403', '503'],
    ],
  ] as const
  for (const [operation, codes] of operations) {
    expect(operation?.security).toEqual([{ bearerAuth: [] }])
    const responses = operation?.responses ?? {}
    expect(Object.keys(responses)).toEqual(codes)
    for (const response of Object.values(responses)) {
      expect(response).toMatchObject({
        headers: {
          'Cache-Control': { schema: { type: 'string', enum: ['private, no-store'] } },
        },
      })
    }
  }
  expect(document.components?.schemas?.PhotoAiConsentResponse).toMatchObject({
    properties: {
      data: { properties: { externalProcessingEnabled: { enum: [false] } } },
    },
  })
})

test('lists null in an enum exactly when the schema type allows null', () => {
  const mismatches: string[] = []
  const visit = (node: unknown, trail: string): void => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${trail}/${index}`))
      return
    }
    if (!node || typeof node !== 'object') return
    const schema = node as Record<string, unknown>
    if (Array.isArray(schema.enum) && schema.type !== undefined) {
      const types = Array.isArray(schema.type) ? schema.type : [schema.type]
      if (types.includes('null') !== schema.enum.includes(null)) mismatches.push(trail)
    }
    for (const [key, child] of Object.entries(schema)) visit(child, `${trail}/${key}`)
  }
  visit(generateHttpOpenApiDocument(), '')
  expect(mismatches).toEqual([])
})
