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
      ['grep', '-l', '-I', '-E', '-e', pattern, '--', ...paths],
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

  it('[P0] keeps the key out of every client and shared package', () => {
    expect(
      gitGrep(
        'OPENAI_API_KEY|(NEXT_PUBLIC|EXPO_PUBLIC)_[A-Z_]*OPENAI',
        'apps/web',
        'apps/mobile',
        'packages'
      )
    ).toStrictEqual([])
  })

  it('[P0] commits no key-shaped OpenAI credential', () => {
    expect(
      gitGrep('(^|[^A-Za-z0-9_-])sk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}', '.')
    ).toStrictEqual([])
  })

  it('[P0] switches live dispatch on in no workflow', () => {
    expect(
      gitGrep('LOOK_IDEAS_ENABLED[^A-Za-z0-9_]+["\']?(true|1|yes)', '.github')
    ).toStrictEqual([])
  })

  it('[P0] passes the OpenAI secret only to the TEA review action input', () => {
    expect(gitGrep('secrets\\.OPENAI_API_KEY', '.github')).toStrictEqual([
      '.github/workflows/tea-test-review.yml',
    ])
    const review = readFileSync(
      resolve(ROOT, '.github/workflows/tea-test-review.yml'),
      'utf8'
    )
    const references = review
      .split('\n')
      .filter((line) => line.includes('secrets.OPENAI_API_KEY'))
      .map((line) => line.trim())
    expect(references).toStrictEqual(['openai-api-key: ${{ secrets.OPENAI_API_KEY }}'])
    expect(review).not.toMatch(/^\s*OPENAI_API_KEY\s*:/m)
  })
})
