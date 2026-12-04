#!/usr/bin/env node
// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
//
// CX-06 (S4-06, S4-15): the targeted R8 reflection mutant for `minifiedDebuggable`. RevenueCat
// keeps itself (`-keep class com.revenuecat.** { *; }`), so the mutant targets one of our local
// modules instead.
//
// `ModalSystemBarsModule` (apps/mobile/modules/modal-system-bars) is reached only by reflection:
// the generated ExpoModulesPackageList names the class with a class literal, and
// expo-modules-core's ModuleRegistry.register(provider) builds every module with
// `type.getDeclaredConstructor().newInstance()` when the app's AppContext starts. No code calls
// the constructor directly, so expo-modules-core's consumer rule
// `-keep,allowoptimization,allowobfuscation class * extends expo.modules.kotlin.modules.Module {
// public <init>(); ... }` is the only thing that keeps it (`-whyareyoukeeping` names that rule).
//
// The mutant narrows that rule to every Module but this one, in a prebuild copy only: it writes a
// narrowed copy of the rules next to the copy's android/ project and points expo-modules-core's
// consumer rules at it from the copy's root build.gradle. node_modules is never written. R8 then
// strips the constructor, ModuleRegistry throws NoSuchMethodException at startup, and the S4-15
// journey on that build must fail at launch.
//
//   node scripts/lib/cx06-reflection-mutant.mjs apply --android <prebuild copy>/android
//   node scripts/lib/cx06-reflection-mutant.mjs check --apk <app-minifiedDebuggable.apk>
//   node scripts/lib/cx06-reflection-mutant.mjs verify --stock <stock.apk> --mutant <mutant.apk>
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { badgingDebuggable, badgingPackage } from './minified-debuggable-evidence.mjs'

export const TARGET_CLASS = 'expo.modules.modalsystembars.ModalSystemBarsModule'
export const RETAINED_CONTROL_CLASS =
  'expo.modules.accessibilityfocus.AccessibilityFocusModule'
export const MODULE_RULE =
  '-keep,allowoptimization,allowobfuscation class * extends expo.modules.kotlin.modules.Module {'
export const RULES_FILE = 'cx06-expo-modules-core-rules.pro'
const MARKER = '// CX-06 reflection mutant'
const APP_ID = 'com.couturecast.app'
const REQUIRED_MEMBER_RULE = 'public <init>();'

export const keepReasonQuery = (target = TARGET_CLASS) =>
  `-whyareyoukeeping class ${target} { ${REQUIRED_MEMBER_RULE} }`

/** expo-modules-core's rules with the Module rule narrowed to every Module but `target`. */
export function narrowModuleKeepRule(rules, target = TARGET_CLASS) {
  const count = rules.split(MODULE_RULE).length - 1
  if (count !== 1) throw new Error(`cx06_module_rule_count: ${count}`)
  const members = rules.split(MODULE_RULE)[1].split('}')[0]
  if (!members.split(/\r?\n/).some((line) => line.trim() === REQUIRED_MEMBER_RULE))
    throw new Error('cx06_module_constructor_rule_missing')
  return rules.replace(
    MODULE_RULE,
    MODULE_RULE.replace('class * extends', `class !${target},** extends`)
  )
}

/** The root build.gradle block that swaps expo-modules-core's consumer rules for the copy. */
export function gradleBlock(rulesPath) {
  return `
${MARKER}: expo-modules-core consumes the narrowed rules instead of its own.
project(':expo-modules-core') { p ->
  p.plugins.withId('com.android.library') {
    p.extensions.getByName('androidComponents').finalizeDsl { ext ->
      def original = p.file('proguard-rules.pro').canonicalFile
      def consumerRules = ext.defaultConfig.consumerProguardFiles
      def matches = consumerRules.findAll { it.canonicalFile == original }
      if (matches.size() != 1) {
        throw new GradleException("cx06_expected_one_expo_consumer_rule_file")
      }
      consumerRules.remove(matches.first())
      ext.defaultConfig.consumerProguardFiles(new File(${JSON.stringify(rulesPath)}))
    }
  }
}
`
}

/**
 * expo-modules-core's shipped consumer rules, resolved from the app root that holds the copied
 * android/ directory. A copy of android/ alone has no package.json or node_modules to resolve
 * from, so that layout fails with a named error.
 */
export function expoModulesCoreRules(appRoot) {
  if (!fs.existsSync(path.join(appRoot, 'package.json')))
    throw new Error(`cx06_app_root_missing: ${appRoot} has no package.json`)
  let pkg
  try {
    pkg = createRequire(path.join(appRoot, 'package.json')).resolve(
      'expo-modules-core/package.json'
    )
  } catch {
    throw new Error(
      `cx06_app_root_missing: no node_modules above ${appRoot} has expo-modules-core`
    )
  }
  const rules = path.join(path.dirname(pkg), 'android/proguard-rules.pro')
  if (!fs.existsSync(rules)) throw new Error(`cx06_rules_missing: ${rules}`)
  return rules
}

/** Applies the mutant to a prebuilt android/ directory that is not part of a git checkout. */
export function applyMutant({ androidRoot, rulesSource, target = TARGET_CLASS }) {
  const real = fs.realpathSync(androidRoot)
  const gitEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  )
  const git = spawnSync('git', ['-C', real, 'rev-parse', '--is-inside-work-tree'], {
    encoding: 'utf8',
    env: { ...gitEnv, LC_ALL: 'C' },
    timeout: 10_000,
    killSignal: 'SIGKILL',
  })
  if (git.status === 0) throw new Error('cx06_refuses_a_git_checkout')
  if (git.status !== 128 || !git.stderr?.startsWith('fatal: not a git repository'))
    throw new Error('cx06_cannot_verify_prebuild_copy')
  const buildGradle = path.join(real, 'build.gradle')
  if (!fs.lstatSync(buildGradle).isFile())
    throw new Error('cx06_build_gradle_copy_required')
  const current = fs.readFileSync(buildGradle, 'utf8')
  if (current.includes(MARKER)) throw new Error('cx06_already_applied')
  const rulesPath = path.join(real, RULES_FILE)
  fs.writeFileSync(
    rulesPath,
    narrowModuleKeepRule(fs.readFileSync(rulesSource, 'utf8'), target) +
      '\n' +
      keepReasonQuery(target) +
      '\n',
    { flag: 'wx' }
  )
  fs.writeFileSync(buildGradle, current + gradleBlock(rulesPath))
  return { rulesPath, buildGradle, target }
}

/**
 * Whether `dexdump` output holds the class and its no-argument constructor. The class can stay
 * (the class literal keeps it) while R8 strips the constructor reflection needs.
 */
function reflectionState(dexdump, className) {
  const descriptor = `L${className.replaceAll('.', '/')};`
  const classes = dexdump
    .split(/^Class #\d+\s+-\s*$/m)
    .filter(
      (section) =>
        /^\s*Class descriptor\s+: '([^']+)'\s*$/m.exec(section)?.[1] === descriptor
    )
  if (classes.length > 1) throw new Error(`cx06_dex_class_not_unique:${className}`)
  const section = classes[0] ?? ''
  const signatures = [
    ...section.matchAll(
      /^ +name +: '<init>'\r?\n +type +: '\(\)V'\r?\n +access +: (0x[\da-f]+) \([^)]+\)/gim
    ),
  ]
  if (signatures.length > 1)
    throw new Error(`cx06_dex_constructor_not_unique:${className}`)
  return {
    class: classes.length === 1,
    constructor: signatures.length === 1,
    publicConstructor: Boolean(Number(signatures[0]?.[1]) & 1),
  }
}

export function dexState(dexdump, className = TARGET_CLASS) {
  const state = reflectionState(dexdump, className)
  return { class: state.class, constructor: state.constructor }
}

/** Newest build-tools dexdump under ANDROID_HOME (or ANDROID_SDK_ROOT). */
export function findDexdump(env = process.env) {
  const sdk = env.ANDROID_HOME || env.ANDROID_SDK_ROOT
  if (!sdk) throw new Error('cx06_android_sdk_unset')
  const tools = path.join(sdk, 'build-tools')
  const version = fs
    .readdirSync(tools)
    .filter((name) => fs.existsSync(path.join(tools, name, 'dexdump')))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .at(-1)
  if (!version) throw new Error('cx06_dexdump_missing')
  return path.join(tools, version, 'dexdump')
}

function readArtifact(tool, args) {
  const result = spawnSync(tool, args, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024,
    timeout: 120_000,
    killSignal: 'SIGKILL',
  })
  if (result.status !== 0)
    throw new Error(
      `cx06_${path.basename(tool)}_failed:${result.error?.code ?? result.status}`
    )
  return result.stdout
}

const dumpApk = (apk, dexdump) => readArtifact(dexdump, [path.resolve(apk)])

/** Runs dexdump on every dex in the APK and reports the target's state. */
export function checkApk({ apk, dexdump = findDexdump(), className = TARGET_CLASS }) {
  return { className, ...dexState(dumpApk(apk, dexdump), className) }
}

export function apkReflectionState(dexdump) {
  return {
    target: reflectionState(dexdump, TARGET_CLASS),
    retainedControl: reflectionState(dexdump, RETAINED_CONTROL_CLASS),
  }
}

/** One missing reflected constructor, with the target class and unrelated control preserved. */
export function verifyReflectionPair(stock, mutant) {
  if (!stock.target.publicConstructor)
    throw new Error('cx06_stock_constructor_missing_or_not_public')
  if (!mutant.target.class) throw new Error('cx06_mutant_removed_target_class')
  if (mutant.target.constructor)
    throw new Error('cx06_mutant_still_has_target_constructor')
  if (
    !stock.retainedControl.publicConstructor ||
    !mutant.retainedControl.publicConstructor
  )
    throw new Error('cx06_unrelated_constructor_missing_or_not_public')
  return {
    targetClass: TARGET_CLASS,
    retainedControlClass: RETAINED_CONTROL_CLASS,
    stock,
    mutant,
  }
}

function apkIdentity(badging) {
  const packageId = badgingPackage(badging)
  const versionCode = /^package: name='[^']+' versionCode='([0-9]+)'/m.exec(badging)?.[1]
  if (packageId !== APP_ID || !versionCode || !badgingDebuggable(badging))
    throw new Error('cx06_expected_debuggable_app_required')
  return { packageId, versionCode }
}

export function verifyApkBadgings(stock, mutant) {
  const stockIdentity = apkIdentity(stock)
  if (stockIdentity.versionCode !== apkIdentity(mutant).versionCode)
    throw new Error('cx06_apk_versions_differ')
  return stockIdentity
}

export function verifyApks({
  stock,
  mutant,
  dexdump = findDexdump(),
  aapt2 = path.join(path.dirname(dexdump), 'aapt2'),
}) {
  const sha256 = (file) =>
    createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const stockSha256 = sha256(stock)
  const mutantSha256 = sha256(mutant)
  if (stockSha256 === mutantSha256) throw new Error('cx06_same_stock_and_mutant_artifact')
  const badging = (apk) => readArtifact(aapt2, ['dump', 'badging', path.resolve(apk)])
  return {
    ...verifyApkBadgings(badging(stock), badging(mutant)),
    ...verifyReflectionPair(
      apkReflectionState(dumpApk(stock, dexdump)),
      apkReflectionState(dumpApk(mutant, dexdump))
    ),
    stockSha256,
    mutantSha256,
  }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = process.argv.slice(2)
    const [command, flag, value, secondFlag, secondValue] = args
    if (command === 'apply' && flag === '--android' && value && args.length === 3) {
      const appRoot = path.dirname(path.resolve(value))
      console.log(
        JSON.stringify(
          applyMutant({
            androidRoot: value,
            rulesSource: expoModulesCoreRules(appRoot),
          }),
          null,
          2
        )
      )
    } else if (command === 'check' && flag === '--apk' && value && args.length === 3) {
      console.log(JSON.stringify(checkApk({ apk: value }), null, 2))
    } else if (
      command === 'verify' &&
      flag === '--stock' &&
      value &&
      secondFlag === '--mutant' &&
      secondValue &&
      args.length === 5
    ) {
      console.log(
        JSON.stringify(verifyApks({ stock: value, mutant: secondValue }), null, 2)
      )
    } else
      throw new Error(
        'usage: cx06-reflection-mutant.mjs apply --android <dir> | check --apk <apk> | verify --stock <apk> --mutant <apk>'
      )
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
