import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  findAapt2,
  parseMappingClasses,
  parseRemovedClasses,
  variantOutputs,
} from '../lib/minified-debuggable-evidence.mjs'
import { legPaths } from './android-test-store-legs.mjs'

const ANDROID = 'apps/mobile/android'
const OWNERS = [
  'com.revenuecat.purchases.Purchases',
  'com.revenuecat.purchases.hybridcommon.CommonKt',
  'com.revenuecat.purchases.CustomerInfo',
  'com.revenuecat.purchases.APIKeyValidator$APIKeyPlatform',
]
const NAMES = /^(?:CREATOR|GOOGLE|TEST|values|valueOf|getEntries)$/
const OWNER_RULE =
  /^-keep(?:classmembers|classeswithmembers)?(?:,[\w]+)* (?:enum|class) com\.revenuecat\.[\w.*$]+(?: implements android\.os\.Parcelable)?(?= |$)/
const MEMBER_RULE =
  /^(?:<fields>|\*|public static \*\*\[\] values\(\)|public static \*\* valueOf\(java\.lang\.String\)|public static final \*\* CREATOR);$/
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const text = (bytes) => bytes.toString('utf8')
const digest = (file) => sha256(fs.readFileSync(file))

function call(
  binary,
  args,
  label,
  { timeout = 30_000, maxBuffer = 96 * 1024 * 1024 } = {}
) {
  const result = spawnSync(binary, args, { timeout, maxBuffer, killSignal: 'SIGKILL' })
  if (result.status !== 0 || result.error)
    throw new Error(`test_store_provenance_${label}_failed`)
  return result.stdout
}

function zipEntries(file) {
  return text(call('unzip', ['-Z1', file], 'zip_entries')).split(/\r?\n/)
}

function zipBytes(file, entry) {
  return call('unzip', ['-p', file, entry], 'zip_entry')
}

/** Scope the published merged-rule text to RevenueCat declarations and fixed member identifiers. */
export function revenueCatRuleFacts(configuration) {
  return [...configuration.matchAll(/^\s*(-keep[^\n{]*)(?:\{([^}]+)\})?/gm)].flatMap(
    ([, declaration, members]) => {
      const owner = declaration.trim()
      if (OWNER_RULE.exec(owner)?.[0] !== owner) return []
      return [
        {
          owner,
          members: (members ?? '')
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => MEMBER_RULE.test(line)),
        },
      ]
    }
  )
}

function resolvedAars(scratch) {
  const inventory = path.join(scratch, 'selected-aars.json')
  call(
    path.resolve(ANDROID, 'gradlew'),
    [
      '-p',
      ANDROID,
      '--console=plain',
      '--no-configuration-cache',
      '--offline',
      '-PreactNativeArchitectures=x86_64',
      '--init-script',
      path.resolve('scripts/ci/android-test-store-provenance.init.gradle'),
      `-PtestStoreStartupArtifacts=${inventory}`,
      ':app:testStoreStartupRevenueCatArtifacts',
    ],
    'dependency_resolution',
    { timeout: 180_000, maxBuffer: 4 * 1024 * 1024 }
  )
  const rows = JSON.parse(fs.readFileSync(inventory, 'utf8'))
  if (
    !Array.isArray(rows) ||
    !rows.some((row) => row.coordinate?.startsWith('com.revenuecat.purchases:purchases:'))
  )
    throw new Error('test_store_provenance_purchases_missing')
  return rows.map(({ coordinate, file }) => {
    if (
      !/^com\.revenuecat\.purchases:[\w-]+:[\w.+-]+$/.test(coordinate) ||
      !path.isAbsolute(file) ||
      !file.endsWith('.aar')
    )
      throw new Error('test_store_provenance_dependency_invalid')
    const rules = zipEntries(file).includes('proguard.txt')
      ? sha256(zipBytes(file, 'proguard.txt'))
      : null
    return { coordinate, aarSha256: digest(file), consumerRulesSha256: rules }
  })
}

/** Read definitions, not descriptor string references. Only named proof members reach the report. */
export function dexOwners(dump, classNames) {
  return dump.split(/^Class #\d+\s+-$/m).flatMap((entry) => {
    const descriptor = /^\s*Class descriptor\s+: 'L([^']+);'$/m.exec(entry)?.[1]
    const name = descriptor?.replaceAll('/', '.')
    if (!classNames.has(name)) return []
    const members = [...entry.matchAll(/^\s*name\s+: '([^']+)'$/gm)]
      .map((match) => match[1])
      .filter((member) => NAMES.test(member))
    return [{ name, members: [...new Set(members)].sort() }]
  })
}

export function revenueCatUsageFacts(usage) {
  let owner
  const removedMembers = []
  for (const line of usage.split(/\r?\n/)) {
    if (!/^\s/.test(line)) owner = line.endsWith(':') ? line.slice(0, -1) : null
    if (!OWNERS.includes(owner) || !/^\s/.test(line)) continue
    const member = /\b([\w$]+)(?:\([^)]*\))?$/.exec(line.trim())?.[1]
    if (NAMES.test(member)) removedMembers.push({ owner, member })
  }
  return removedMembers
}

export function collectProvenance({
  scratch,
  apk,
  mapping,
  usage,
  configuration,
  dexdump,
  sha,
}) {
  const mappingText = fs.readFileSync(mapping, 'utf8')
  const usageText = fs.readFileSync(usage, 'utf8')
  const mergedRules = fs.readFileSync(configuration, 'utf8')
  const mappings = parseMappingClasses(mappingText)
  const removedClasses = [...parseRemovedClasses(usageText)].filter((name) =>
    /^com\.revenuecat\.[\w.$]+$/.test(name)
  )
  const owners = OWNERS.map((original) => ({
    original,
    mapped: mappings.get(original) ?? null,
    removed: removedClasses.includes(original),
  }))
  const classNames = new Set(
    owners.flatMap(({ original, mapped }) =>
      mapped === null ? [original] : [original, mapped]
    )
  )
  const entries = zipEntries(apk)
  const abis = [
    ...new Set(
      entries.flatMap((entry) => /^lib\/([^/]+)\/[^/]+\.so$/.exec(entry)?.[1] ?? [])
    ),
  ]
  if (abis.length !== 1 || abis[0] !== 'x86_64')
    throw new Error('test_store_provenance_abi_invalid')
  const dexEntries = entries.filter((entry) => /^classes\d*\.dex$/.test(entry))
  if (!dexEntries.length) throw new Error('test_store_provenance_dex_missing')
  const dex = dexEntries.map((entry) => {
    const bytes = zipBytes(apk, entry)
    const file = path.join(scratch, 'inspection.dex')
    fs.writeFileSync(file, bytes)
    const dump = text(call(dexdump, [file], 'dexdump'))
    return { entry, sha256: sha256(bytes), owners: dexOwners(dump, classNames) }
  })
  return {
    sha,
    variant: 'minifiedDebuggable',
    abi: abis[0],
    apk: { sha256: digest(apk), dex },
    mapping: { sha256: digest(mapping), owners },
    usage: {
      sha256: digest(usage),
      removedRevenueCatClasses: removedClasses,
      removedMembers: revenueCatUsageFacts(usage),
    },
    mergedRules: {
      sha256: digest(configuration),
      revenueCatDeclarations: revenueCatRuleFacts(mergedRules),
    },
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'test-store-startup-provenance-'))
  try {
    if (
      process.env.TEST_STORE_STARTUP_ONLY !== '1' ||
      process.env.TEST_STORE_LEG !== 'minified-purchase'
    )
      throw new Error('test_store_provenance_leg_invalid')
    const sha = text(call('git', ['rev-parse', 'HEAD'], 'revision')).trim()
    if (!/^[a-f0-9]{40}$/.test(sha))
      throw new Error('test_store_provenance_revision_invalid')
    const files = variantOutputs(ANDROID)
    const configuration = path.join(path.dirname(files.mapping), 'configuration.txt')
    const dexdump = path.join(path.dirname(findAapt2()), 'dexdump')
    const report = collectProvenance({ scratch, ...files, configuration, dexdump, sha })
    report.resolvedRevenueCat = resolvedAars(scratch)
    const { out } = legPaths(process.env)
    fs.mkdirSync(out, { recursive: true, mode: 0o700 })
    fs.writeFileSync(
      path.join(out, 'startup-build-provenance.json'),
      JSON.stringify(report, null, 2) + '\n',
      { mode: 0o600 }
    )
  } catch (error) {
    const code = /^test_store_provenance_[a-z_]+$/.test(error.message)
      ? error.message
      : 'test_store_provenance_unavailable'
    console.error(code)
    process.exitCode = 1
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}
