// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findAapt2 } from '../lib/minified-debuggable-evidence.mjs'

const WORK_DATABASE = 'androidx.work.impl.WorkDatabase_Impl'
const DESCRIPTOR = 'Landroidx/work/impl/WorkDatabase_Impl;'
const DEFAULT_CONSTRUCTOR = /^\s+name\s+: '<init>'\n\s+type\s+: '\(\)V'$/m

/** Room obtains this generated class and its default constructor by reflection. */
export function workDatabaseReflection(dumps) {
  const matching = []
  for (const dump of dumps) {
    for (const entry of dump.split(/^Class #\d+\s+-$/m)) {
      const descriptor = /^\s+Class descriptor\s+: '([^']+)'$/m.exec(entry)?.[1]
      if (descriptor === DESCRIPTOR) matching.push(DEFAULT_CONSTRUCTOR.test(entry))
    }
  }
  if (matching.length !== 1) throw new Error('sdk58_r8_work_database_not_unique')
  if (!matching[0]) throw new Error('sdk58_r8_work_database_default_constructor_missing')
  return { class: WORK_DATABASE, defaultConstructor: true }
}

function tool(binary, args, encoding) {
  const result = spawnSync(binary, args, {
    encoding,
    maxBuffer: 128 * 1024 * 1024,
    timeout: 120_000,
    killSignal: 'SIGKILL',
  })
  if (result.status !== 0)
    throw new Error(
      `sdk58_r8_artifact_reader_failed:${path.basename(binary)}:${result.error?.code ?? result.status}`
    )
  return result.stdout
}

function* dexDumps(archive, prefix, directory, dexdump) {
  const entries = tool('unzip', ['-Z1', archive], 'utf8').split('\n')
  const files = entries.filter((entry) => {
    if (!entry.startsWith(prefix)) return false
    return /^classes\d*\.dex$/.test(entry.slice(prefix.length))
  })
  if (!files.length) throw new Error('sdk58_r8_artifact_dex_missing')
  const file = path.join(directory, 'class-inspection.dex')
  for (const entry of files) {
    fs.writeFileSync(file, tool('unzip', ['-p', archive, entry], null))
    yield tool(dexdump, [file], 'utf8')
  }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [release, minified] = process.argv.slice(2)
  if (!release || !minified)
    throw new Error('sdk58_r8_release_aab_and_minified_apk_required')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk58-r8-dex-'))
  try {
    const dexdump = path.join(path.dirname(findAapt2()), 'dexdump')
    const reports = {
      release: workDatabaseReflection(dexDumps(release, 'base/dex/', directory, dexdump)),
      minifiedDebuggable: workDatabaseReflection(
        dexDumps(minified, '', directory, dexdump)
      ),
    }
    console.log(JSON.stringify(reports))
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}
