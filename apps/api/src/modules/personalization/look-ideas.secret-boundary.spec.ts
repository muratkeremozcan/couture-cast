// Learning path Step 105: AI look ideas on a direct OpenAI provider.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-105-ai-look-ideas-on-a-direct-openai-provider
// CC-8.2 AC3 and AC4: the OpenAI key stays server-only and no CI job can switch live dispatch on.
// The provider-level gates live in look-ideas.provider.spec.ts; this file guards the repository.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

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
    const review = readFileSync(
      resolve(ROOT, '.github/workflows/tea-test-review.yml'),
      'utf8'
    )
    const references = review
      .split('\n')
      .filter((line) => line.includes('OPENAI_API_KEY'))
      .map((line) => line.trim())
    expect(references).toStrictEqual(['openai-api-key: ${{ secrets.OPENAI_API_KEY }}'])
  })
})
