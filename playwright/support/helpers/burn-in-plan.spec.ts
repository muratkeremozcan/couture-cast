// Learning path Step 117: Epic 8 closeout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-117-epic-8-closeout
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import burnInConfig from '../../config/.burn-in.config'
import {
  BURN_IN_MAX_SHARDS,
  BURN_IN_RUNS_PER_SHARD,
  listedRuns,
  planOutputs,
  shardCommand,
  shardCount,
  workspaceSources,
} from '../../scripts/burn-in-changed'

// The burn-in matrix is sized from the plan, so a PR that changes many specs fans out
// instead of running past the 20-minute PR job limit in one job.
describe('burn-in plan sizing', () => {
  it('sizes one shard per budget of test runs, at least one and at most the cap', () => {
    expect(BURN_IN_RUNS_PER_SHARD).toBe(128)
    expect(shardCount(0)).toBe(1)
    expect(shardCount(1)).toBe(1)
    expect(shardCount(128)).toBe(1)
    expect(shardCount(129)).toBe(2)
    expect(shardCount(192)).toBe(2)
    expect(shardCount(465)).toBe(4)
    expect(shardCount(1_024)).toBe(8)
    expect(shardCount(10_000)).toBe(BURN_IN_MAX_SHARDS)
    expect(shardCount(21, { perShard: 10, max: 3 })).toBe(3)
    expect(shardCount(31, { perShard: 10, max: 3 })).toBe(3)
  })

  it('reads the run count from playwright --list, repeats included', () => {
    expect(
      listedRuns('  [chromium] › a.spec.ts:1:1 › x\nTotal: 465 tests in 22 files\n')
    ).toBe(465)
    expect(listedRuns('Total: 1 test in 1 file')).toBe(1)
    expect(() => listedRuns('no tests found')).toThrow('printed no total')
  })

  it('writes the plan as step outputs with the matrix list of shard numbers', () => {
    expect(planOutputs({ mode: 'targeted', runs: 192, shards: shardCount(192) })).toBe(
      'mode=targeted\nruns=192\ntotal=2\nshards=[1,2]'
    )
    expect(planOutputs({ mode: 'fallback', runs: 0, shards: 1 })).toBe(
      'mode=fallback\nruns=0\ntotal=1\nshards=[1]'
    )
  })

  it('runs one shard with its own --shard in place of the library one, and the Action arguments last', () => {
    const command = [
      'test',
      '^/repo/a\\.spec\\.ts$',
      '--shard=1/1',
      '--repeat-each=3',
      '--retries=0',
    ]
    expect(shardCommand(command, '2/3', ' --add-reporter=/tmp/psp/reporter.js ')).toEqual(
      [
        'test',
        '^/repo/a\\.spec\\.ts$',
        '--repeat-each=3',
        '--retries=0',
        '--shard=2/3',
        '--add-reporter=/tmp/psp/reporter.js',
      ]
    )
    // No history or the Action skipped: PSP_ARGS is empty and Playwright's own --shard splits.
    expect(shardCommand(command, '1/1', '')).toEqual([
      'test',
      '^/repo/a\\.spec\\.ts$',
      '--repeat-each=3',
      '--retries=0',
      '--shard=1/1',
    ])
    expect(shardCommand(command, '1/2')).toContain('--shard=1/2')
  })

  it('follows a workspace build output back to the sources a change touches', () => {
    const root = path.resolve(__dirname, '../../..')
    const at = (file: string) => path.join(root, file)
    expect(workspaceSources(at('packages/utils/dist/index.js'), root)).toEqual([
      at('packages/utils/src/index.ts'),
    ])
    expect(workspaceSources(at('packages/config/dist/index.d.ts'), root)).toEqual([
      at('packages/config/src/index.ts'),
    ])
    expect(workspaceSources(at('packages/utils/src/index.ts'), root)).toEqual([])
    expect(workspaceSources(at('playwright/support/helpers/api-test.ts'), root)).toEqual(
      []
    )
  })
})

describe('burn-in selection', () => {
  // The library's own matcher over the committed config, as burn-in-changed.ts loads them.
  const entry = createRequire(path.resolve(__dirname, '../../../package.json')).resolve(
    '@seontechnologies/playwright-utils/burn-in'
  )
  const { BurnInAnalyzer } = createRequire(entry)('./core/analyzer') as {
    BurnInAnalyzer: new (
      config: typeof burnInConfig,
      options: object
    ) => { isSkipBurnInFile: (file: string) => boolean }
  }
  const analyzer = new BurnInAnalyzer(burnInConfig, {})

  it('leaves real-session and production-only specs to their own lanes', () => {
    // PR 347 (0314fa163): the generic burn-in picked the changed real-session spec, skipped all
    // 12 runs outside its stack and failed the PSP check.
    expect(
      analyzer.isSkipBurnInFile('playwright/tests/settings-sections-real-session.spec.ts')
    ).toBe(true)
    expect(analyzer.isSkipBurnInFile('playwright/tests/prod-status.prod.spec.ts')).toBe(
      true
    )
  })

  it('still burns in an ordinary spec', () => {
    expect(analyzer.isSkipBurnInFile('playwright/tests/settings-sections.spec.ts')).toBe(
      false
    )
    expect(analyzer.isSkipBurnInFile('playwright/tests/real-session-notes.spec.ts')).toBe(
      false
    )
  })
})
