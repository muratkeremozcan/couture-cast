// Learning path Step 105: AI look ideas on a direct OpenAI provider.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-105-ai-look-ideas-on-a-direct-openai-provider
// CC-8.2 AC3 and AC4: the OpenAI key stays server-only and no CI job can switch live dispatch on.
// The provider-level gates live in look-ideas.provider.spec.ts; this file guards the repository.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'

const ROOT = resolve(__dirname, '../../../../..')

function gitGrep(pattern: string, ...paths: string[]): string[] {
  try {
    return execFileSync(
      'git',
      // --untracked also covers new files before git add; ignored files (.env.*,
      // node_modules, build output) stay excluded.
      ['grep', '-l', '-I', '--untracked', '-E', '-e', pattern, '--', ...paths],
      { cwd: ROOT, encoding: 'utf8' }
    )
      .split('\n')
      .filter(Boolean)
      .sort()
  } catch (error) {
    // git grep exits 1 when nothing matches; anything else is a real failure.
    if ((error as { status?: number }).status === 1) return []
    throw error
  }
}

describe('CC-8.2 OpenAI key boundary', () => {
  it('[P0] runs against the repository root', () => {
    expect(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).toContain('"workspaces"')
  })

  it('[P0] finds the server read of the key, so an empty match below is not a blind search', () => {
    expect(gitGrep('OPENAI_API_KEY', 'apps/api/src/modules/personalization')).toContain(
      'apps/api/src/modules/personalization/look-ideas.provider.ts'
    )
  })

  it('[P0] confines every OPENAI_API_KEY reference to the server provider and known config', () => {
    // Planning docs describe the key by name; every other hit is reviewed here.
    expect(gitGrep('OPENAI_API_KEY', '.', ':(exclude)_bmad-output')).toStrictEqual([
      // Server-only documentation with no value.
      '.env.example',
      // TEA review action input; asserted line by line below.
      '.github/workflows/tea-test-review.yml',
      // The provider and its own guards.
      'apps/api/src/modules/personalization/look-ideas.provider.spec.ts',
      'apps/api/src/modules/personalization/look-ideas.provider.ts',
      'apps/api/src/modules/personalization/look-ideas.secret-boundary.spec.ts',
      // Community text fixture quoting that workflow line as clean sample text.
      'apps/api/test/fixtures/community-text-acceptance/clean-symbol-snippets.json',
      // PR #349: the local-stack guard keeps the key to the value the caller's own shell set,
      // never a deployed env file's, and its spec asserts that; neither carries a value.
      'playwright/support/helpers/caller-owned-env.spec.ts',
      'scripts/lib/caller-owned-env.mjs',
      // Local Supabase Studio reads the developer's own key from the shell.
      'supabase/config.toml',
    ])
  })

  it('[P0] exposes no OpenAI value through a client-public prefix', () => {
    expect(
      gitGrep('(NEXT_PUBLIC|EXPO_PUBLIC)_[A-Z0-9_]*OPENAI', '.', ':(exclude)_bmad-output')
    ).toStrictEqual([])
  })

  it('[P0] commits no key-shaped OpenAI credential', () => {
    expect(
      gitGrep('(^|[^A-Za-z0-9_-])sk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}', '.')
    ).toStrictEqual([])
  })

  it('[P0] leaves the live dispatch switch out of every workflow', () => {
    expect(gitGrep('LOOK_IDEAS_ENABLED', '.github')).toStrictEqual([])
  })

  it('[P0] passes the OpenAI secret only to the TEA review action input', () => {
    // Parsed, so the same line moved into a job or step env mapping fails here.
    const workflows = readdirSync(resolve(ROOT, '.github/workflows')).filter((name) =>
      /\.ya?ml$/.test(name)
    )
    const references: { file: string; path: string; value: unknown }[] = []
    for (const file of workflows) {
      const visit = (node: unknown, path: string[]) => {
        if (typeof node === 'string') {
          if (node.includes('OPENAI_API_KEY'))
            references.push({ file, path: path.join('.'), value: node })
          return
        }
        if (node === null || typeof node !== 'object') return
        for (const [key, child] of Object.entries(node)) {
          if (key.includes('OPENAI_API_KEY'))
            references.push({ file, path: [...path, key].join('.'), value: child })
          visit(child, [...path, key])
        }
      }
      visit(parseYaml(readFileSync(resolve(ROOT, '.github/workflows', file), 'utf8')), [])
    }

    expect(references).toHaveLength(1)
    const [reference] = references
    expect(reference?.file).toBe('tea-test-review.yml')
    expect(reference?.value).toBe('${{ secrets.OPENAI_API_KEY }}')
    const match = /^jobs\.([^.]+)\.steps\.(\d+)\.with\.openai-api-key$/.exec(
      reference?.path ?? ''
    )
    expect(match).not.toBeNull()

    const review = parseYaml(
      readFileSync(resolve(ROOT, '.github/workflows/tea-test-review.yml'), 'utf8')
    ) as {
      jobs: Record<string, { env?: unknown; steps: { uses?: string; env?: unknown }[] }>
    }
    const job = review.jobs[match![1]!]!
    const step = job.steps[Number(match![2])]!
    expect(step.uses).toMatch(/^muratkeremozcan\/tea-test-review@/)
    expect(JSON.stringify([job.env ?? null, step.env ?? null])).not.toContain('OPENAI')
  })
})
