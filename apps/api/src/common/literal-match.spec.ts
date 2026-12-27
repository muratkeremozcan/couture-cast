// Learning path Step 104: Email signup and database identity safety.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-104-email-signup-and-database-identity-safety
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { sameAddress } from './literal-match.js'

describe('sameAddress', () => {
  it('keeps every wildcard in an address literal and ignores case', () => {
    expect(sameAddress('ann_lee%x\\y@example.test')).toEqual({
      equals: 'ann\\_lee\\%x\\\\y@example.test',
      mode: 'insensitive',
    })
    expect(sameAddress('person@example.test').equals).toBe('person@example.test')
  })

  // An unescaped lookup let one member's address match another member's account.
  it('is the only way product code matches an address ignoring case', () => {
    const files = execFileSync(
      'git',
      ['grep', '-lE', '--untracked', "mode: 'insensitive'", '--', '*.ts', ':!*.spec.ts'],
      { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }
    )
      .trim()
      .split('\n')
      .sort()
    expect(files).toEqual(
      [
        'common/literal-match.ts',
        // Its type names the shape the guardian lookup passes.
        'testing/guardian/in-memory-guardian-prisma.ts',
        // Escapes its search term with escapeLikePattern.
        'modules/wardrobe/wardrobe-capsule.repository.ts',
      ].sort()
    )
  })
})
