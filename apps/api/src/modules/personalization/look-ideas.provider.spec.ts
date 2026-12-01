// Learning path Step 105: AI look ideas on a direct OpenAI provider.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-105-ai-look-ideas-on-a-direct-openai-provider
// Builds on Step 80 (CC-7.23): the request contract, size cap and fail-closed gates are kept.
import { createServer } from 'node:http'
import net, { type AddressInfo } from 'node:net'
import {
  createMemberLookbook,
  MEMBER_LOOKBOOK_DESCRIPTION_CHOICES,
  memberLookbookRankingCandidates,
} from '@couture/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LOOK_IDEA_MODEL,
  OpenAILookIdeaProvider,
  type LookIdeaProviderInput,
} from './look-ideas.provider.js'

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'
// Synthetic, deliberately not key-shaped: committed fixtures never hold an sk- value.
const KEY = 'fixture-openai-credential'

const input: LookIdeaProviderInput = {
  weather: 'mild-dry',
  profile: null,
  candidates: memberLookbookRankingCandidates(createMemberLookbook('mild-dry')),
}
const fixtureOutput = {
  ideas: input.candidates.map(({ lookId }) => ({
    lookId,
    description: 'A simple mix for a mild day.',
  })),
}
const completion = {
  choices: [
    {
      finish_reason: 'stop',
      message: {
        role: 'assistant',
        content: JSON.stringify(fixtureOutput),
        refusal: null,
      },
    },
  ],
}

const fetch = vi.fn<typeof globalThis.fetch>()

function stubEnabledEnvironment() {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('CI', undefined)
  vi.stubEnv('TEST_ENV', undefined)
  vi.stubEnv('VERCEL_ENV', undefined)
  vi.stubEnv('LOOK_IDEAS_ENABLED', 'true')
  vi.stubEnv('OPENAI_API_KEY', KEY)
  vi.stubEnv('AI_GATEWAY_API_KEY', undefined)
  vi.stubEnv('VERCEL_OIDC_TOKEN', undefined)
}

function requestOf(call: number) {
  const [url, init] = fetch.mock.calls[call]!
  return {
    url,
    init,
    payload: JSON.parse(init?.body as string) as Record<string, unknown>,
  }
}

beforeEach(() => {
  fetch.mockReset().mockImplementation(() => Promise.resolve(Response.json(completion)))
  vi.stubGlobal('fetch', fetch)
  stubEnabledEnvironment()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('CC-8.2 direct OpenAI look ideas provider', () => {
  it('[P0] sends one bounded, non-stored structured request to the fixed OpenAI endpoint', async () => {
    const signal = new AbortController().signal
    const provider = new OpenAILookIdeaProvider()

    expect(provider.enabled).toBe(true)
    await expect(provider.generate(input, signal)).resolves.toEqual(fixtureOutput)
    expect(fetch).toHaveBeenCalledTimes(1)

    const { url, init, payload } = requestOf(0)
    expect(url).toBe(OPENAI_URL)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', signal })
    expect(init?.headers).toStrictEqual({
      authorization: `Bearer ${KEY}`,
      'content-type': 'application/json',
    })

    // Exact key set: nothing else (user, safety_identifier, metadata, Gateway
    // providerOptions, max_tokens) can carry account data or a retention override.
    expect(Object.keys(payload).sort()).toStrictEqual(
      [
        'max_completion_tokens',
        'messages',
        'model',
        'reasoning_effort',
        'response_format',
        'store',
      ].sort()
    )
    expect(payload).toMatchObject({
      model: LOOK_IDEA_MODEL,
      max_completion_tokens: 400,
      reasoning_effort: 'none',
      store: false,
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'look_ideas',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['ideas'],
            properties: {
              ideas: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['lookId', 'description'],
                  properties: {
                    lookId: {
                      type: 'string',
                      enum: input.candidates.map(({ lookId }) => lookId),
                    },
                    description: {
                      type: 'string',
                      enum: MEMBER_LOOKBOOK_DESCRIPTION_CHOICES,
                    },
                  },
                },
              },
            },
          },
        },
      },
    })

    const messages = payload.messages as { role: string; content: string }[]
    expect(messages).toHaveLength(2)
    expect(messages[0]?.role).toBe('system')
    expect(messages[0]?.content).toContain('Describe the clothes and weather.')
    expect(messages[1]).toStrictEqual({ role: 'user', content: JSON.stringify(input) })
    // The provider input is only enumerated style choices, coarse weather and catalog ids.
    expect(Object.keys(JSON.parse(messages[1]!.content) as object).sort()).toStrictEqual(
      ['candidates', 'profile', 'weather'].sort()
    )
  })

  it('[P0] pins a dated model snapshot, never a floating alias', () => {
    expect(LOOK_IDEA_MODEL).toBe('gpt-5.4-nano-2026-03-17')
    expect(LOOK_IDEA_MODEL).toMatch(/-\d{4}-\d{2}-\d{2}$/)
  })

  it('[P0] reads the key at use time on the same provider instance', async () => {
    const provider = new OpenAILookIdeaProvider()
    const signal = new AbortController().signal

    await expect(provider.generate(input, signal)).resolves.toEqual(fixtureOutput)
    vi.stubEnv('OPENAI_API_KEY', 'fixture-openai-credential-rotated')
    await expect(provider.generate(input, signal)).resolves.toEqual(fixtureOutput)

    expect(
      fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('authorization'))
    ).toEqual([`Bearer ${KEY}`, 'Bearer fixture-openai-credential-rotated'])
  })

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['whitespace', '   '],
  ] as const)('[P0] fails closed when the key is %s', async (_label, value) => {
    vi.stubEnv('OPENAI_API_KEY', value)
    const provider = new OpenAILookIdeaProvider()

    expect(provider.enabled).toBe(false)
    await expect(
      provider.generate(input, new AbortController().signal)
    ).resolves.toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN'] as const)(
    '[P0] ignores the retired Gateway credential %s',
    async (legacy) => {
      vi.stubEnv('OPENAI_API_KEY', undefined)
      vi.stubEnv(legacy, 'fixture-gateway-credential')
      const provider = new OpenAILookIdeaProvider()

      expect(provider.enabled).toBe(false)
      await expect(
        provider.generate(input, new AbortController().signal)
      ).resolves.toBeNull()
      expect(fetch).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['CI', 'true'],
    ['CI', '1'],
    ['NODE_ENV', 'test'],
    ['TEST_ENV', 'local'],
    ['TEST_ENV', 'preview'],
    ['TEST_ENV', 'test'],
    ['TEST_ENV', ' Local '],
    ['NODE_ENV', ' Test '],
    ['VERCEL_ENV', 'preview'],
    ['VERCEL_ENV', 'Preview'],
    ['VERCEL_ENV', ' preview '],
    ['LOOK_IDEAS_ENABLED', undefined],
    ['LOOK_IDEAS_ENABLED', 'false'],
    ['LOOK_IDEAS_ENABLED', 'TRUE'],
  ] as const)(
    '[P0] blocks live dispatch with a key present when %s=%s',
    async (name, value) => {
      vi.stubEnv(name, value)
      const provider = new OpenAILookIdeaProvider()

      expect(provider.enabled).toBe(false)
      await expect(
        provider.generate(input, new AbortController().signal)
      ).resolves.toBeNull()
      expect(fetch).not.toHaveBeenCalled()
    }
  )

  it('[P0] sends nothing out of the process under CI=true with a key present', async () => {
    // The fixture stub is removed. globalThis.fetch is now the test-setup.ts wrapper that
    // throws on non-loopback hosts, so the fetch spy proves the provider never even tried,
    // and the socket spy proves no raw connection opened below that wrapper.
    vi.unstubAllGlobals()
    vi.stubEnv('CI', 'true')
    const realFetch = vi.spyOn(globalThis, 'fetch')
    const connect = vi.spyOn(net.Socket.prototype, 'connect')

    // Positive control: the detectors see a real loopback request, so a zero below
    // means no connection, not a blind spy.
    const server = createServer((_request, response) => response.end('ok'))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    try {
      const { port } = server.address() as AddressInfo
      await (await globalThis.fetch(`http://127.0.0.1:${port}/`)).text()
      expect(realFetch).toHaveBeenCalledTimes(1)
      expect(connect).toHaveBeenCalled()
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
    realFetch.mockClear()
    connect.mockClear()

    const provider = new OpenAILookIdeaProvider()
    expect(provider.enabled).toBe(false)
    await expect(
      provider.generate(input, new AbortController().signal)
    ).resolves.toBeNull()
    expect(realFetch).not.toHaveBeenCalled()
    expect(connect).not.toHaveBeenCalled()
  })

  it('[P0] cancels a failed response and keeps the key and upstream body out of the error', async () => {
    const cancelled = vi.fn()
    const echoedBody = JSON.stringify({
      error: { message: `Incorrect API key provided: ${KEY}`, code: 'invalid_api_key' },
    })
    fetch.mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(echoedBody))
          },
          cancel: cancelled,
        }),
        { status: 401 }
      )
    )

    const error = await new OpenAILookIdeaProvider()
      .generate(input, new AbortController().signal)
      .then(
        () => undefined,
        (reason: unknown) => reason
      )

    expect(error).toBeInstanceOf(Error)
    const message = (error as Error).message
    expect(message).toBe('Look ideas provider request failed')
    expect(message).not.toContain(KEY)
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(KEY)
    expect(cancelled).toHaveBeenCalledOnce()
  })

  it.each(['declared length', 'streamed bytes'] as const)(
    '[P0] cancels an oversized response detected by %s before parsing it',
    async (sizeSource) => {
      const cancel = vi.fn()
      const streamed = sizeSource === 'streamed bytes'
      fetch.mockResolvedValueOnce(
        new Response(
          new ReadableStream({
            start(controller) {
              if (streamed) {
                controller.enqueue(new Uint8Array(16_384))
                controller.enqueue(new Uint8Array(16_385))
              }
            },
            cancel,
          }),
          { headers: streamed ? {} : { 'content-length': '32769' } }
        )
      )

      await expect(
        new OpenAILookIdeaProvider().generate(input, new AbortController().signal)
      ).rejects.toThrow('Look ideas provider response exceeded the size limit')
      expect(cancel).toHaveBeenCalledOnce()
    }
  )

  it('[P1] rejects an empty successful response', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 200 }))

    await expect(
      new OpenAILookIdeaProvider().generate(input, new AbortController().signal)
    ).rejects.toThrow('Look ideas provider returned an empty response')
  })

  it.each([
    [
      'a truncated completion',
      { finish_reason: 'length', message: { content: '{"ideas":', refusal: null } },
    ],
    [
      'a length-stopped completion whose content still parses',
      {
        finish_reason: 'length',
        message: { content: JSON.stringify(fixtureOutput), refusal: null },
      },
    ],
    [
      'a structured output refusal',
      { finish_reason: 'stop', message: { content: null, refusal: 'Cannot comply.' } },
    ],
    [
      'a tool call',
      { finish_reason: 'tool_calls', message: { content: null, tool_calls: [] } },
    ],
  ] as const)(
    '[P1] rejects %s before parsing it as a ranking',
    async (_label, choice) => {
      fetch.mockResolvedValueOnce(Response.json({ choices: [choice] }))

      await expect(
        new OpenAILookIdeaProvider().generate(input, new AbortController().signal)
      ).rejects.toThrow()
      expect(fetch).toHaveBeenCalledTimes(1)
    }
  )
})
