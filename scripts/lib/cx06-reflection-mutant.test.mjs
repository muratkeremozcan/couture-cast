// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
//
// CX-06: the mutant narrows exactly expo-modules-core's Module keep rule, and only for
// ModalSystemBarsModule, in a prebuild copy. The dexdump fixtures copy the 2026-11-13 builds:
// the control keeps the constructor, the mutant leaves an abstract shell with no methods.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  MODULE_RULE,
  RETAINED_CONTROL_CLASS,
  RULES_FILE,
  TARGET_CLASS,
  apkReflectionState,
  applyMutant,
  dexState,
  expoModulesCoreRules,
  keepReasonQuery,
  narrowModuleKeepRule,
  verifyApkBadgings,
  verifyReflectionPair,
} from './cx06-reflection-mutant.mjs'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const shippedRules = fs.readFileSync(
  expoModulesCoreRules(path.join(repoRoot, 'apps/mobile')),
  'utf8'
)
const NARROWED =
  '-keep,allowoptimization,allowobfuscation class !expo.modules.modalsystembars.ModalSystemBarsModule,** extends expo.modules.kotlin.modules.Module {'

test('the shipped expo-modules-core rules narrow to every Module but the target', () => {
  const narrowed = narrowModuleKeepRule(shippedRules)
  assert.equal(narrowed, shippedRules.replace(MODULE_RULE, NARROWED))
  // Every other rule is untouched, the constructor and definition() keeps included.
  assert.match(
    narrowed,
    /public <init>\(\);\n {2}public expo\.modules\.kotlin\.modules\.ModuleDefinitionData definition\(\);/
  )
  assert.throws(
    () => narrowModuleKeepRule(shippedRules.replace(MODULE_RULE, '')),
    /cx06_module_rule_count: 0/
  )
  assert.throws(
    () => narrowModuleKeepRule(`${shippedRules}\n${MODULE_RULE}\n}`),
    /cx06_module_rule_count: 2/
  )
  assert.throws(
    () => narrowModuleKeepRule(shippedRules.replace('  public <init>();\n', '')),
    /cx06_module_constructor_rule_missing/
  )
})

test('applying writes the narrowed rules and the build.gradle swap once, outside any checkout', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'couture-cx06-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const android = path.join(root, 'android')
  fs.mkdirSync(android)
  fs.writeFileSync(
    path.join(android, 'build.gradle'),
    'apply plugin: "expo-root-project"\n'
  )
  const rulesSource = path.join(root, 'proguard-rules.pro')
  fs.writeFileSync(rulesSource, shippedRules)

  const applied = applyMutant({ androidRoot: android, rulesSource })
  const rulesPath = path.join(fs.realpathSync(android), RULES_FILE)
  assert.equal(applied.rulesPath, rulesPath)
  const narrowed = fs.readFileSync(rulesPath, 'utf8')
  assert.ok(narrowed.includes(NARROWED))
  assert.ok(narrowed.includes(keepReasonQuery()))
  const gradle = fs.readFileSync(path.join(android, 'build.gradle'), 'utf8')
  assert.match(gradle, /project\(':expo-modules-core'\)/)
  assert.match(gradle, /consumerRules\.findAll \{ it\.canonicalFile == original \}/)
  assert.match(gradle, /matches\.size\(\) != 1/)
  assert.match(gradle, /consumerRules\.remove\(matches\.first\(\)\)/)
  assert.doesNotMatch(gradle, /consumerProguardFiles\.clear\(/)
  assert.ok(gradle.includes(JSON.stringify(rulesPath)))
  assert.equal(
    fs.readFileSync(rulesSource, 'utf8'),
    shippedRules,
    'the source is never written'
  )
  assert.throws(
    () => applyMutant({ androidRoot: android, rulesSource }),
    /cx06_already_applied/
  )

  // The repository itself is a git checkout: the mutant refuses it.
  assert.throws(
    () =>
      applyMutant({
        androidRoot: path.join(repoRoot, 'apps/mobile'),
        rulesSource,
      }),
    /cx06_refuses_a_git_checkout/
  )
})

test('refuses a prebuild copy that links its Gradle config or rules destination elsewhere', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'couture-cx06-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const android = path.join(root, 'android')
  fs.mkdirSync(android)
  const outside = path.join(root, 'outside.gradle')
  const buildGradle = path.join(android, 'build.gradle')
  const rulesPath = path.join(android, RULES_FILE)
  fs.writeFileSync(outside, 'outside the copied Android project\n')
  const args = {
    androidRoot: android,
    rulesSource: expoModulesCoreRules(path.join(repoRoot, 'apps/mobile')),
  }
  fs.symlinkSync(outside, buildGradle)
  assert.throws(() => applyMutant(args), /cx06_build_gradle_copy_required/)
  assert.equal(fs.existsSync(rulesPath), false)
  fs.unlinkSync(buildGradle)
  fs.writeFileSync(buildGradle, 'isolated Gradle config\n')
  fs.symlinkSync(outside, rulesPath)
  assert.throws(() => applyMutant(args), { code: 'EEXIST' })
  assert.equal(fs.readFileSync(buildGradle, 'utf8'), 'isolated Gradle config\n')
  assert.equal(fs.readFileSync(outside, 'utf8'), 'outside the copied Android project\n')
})

const CONTROL_DEX = `Class #7320            -
  Class descriptor  : 'Lexpo/modules/modalsystembars/ModalSystemBarsModule;'
  Access flags      : 0x0011 (PUBLIC FINAL)
  Superclass        : 'Lexpo/modules/kotlin/modules/Module;'
  Direct methods    -
    #0              : (in Lexpo/modules/modalsystembars/ModalSystemBarsModule;)
      name          : '<init>'
      type          : '()V'
      access        : 0x10001 (PUBLIC CONSTRUCTOR)
  Virtual methods   -
    #0              : (in Lexpo/modules/modalsystembars/ModalSystemBarsModule;)
      name          : 'definition'
      type          : '()Lexpo/modules/kotlin/modules/ModuleDefinitionData;'
Class #7321            -
  Class descriptor  : 'Lexpo/modules/notifications/ModuleNotFoundException;'
  Direct methods    -
    #0              : (in Lexpo/modules/notifications/ModuleNotFoundException;)
      name          : '<init>'
      type          : '()V'
`
const MUTANT_DEX = `Class #7320            -
  Class descriptor  : 'Lexpo/modules/modalsystembars/ModalSystemBarsModule;'
  Access flags      : 0x0401 (PUBLIC ABSTRACT)
  Superclass        : 'Lexpo/modules/kotlin/modules/Module;'
  Interfaces        -
  Static fields     -
  Instance fields   -
  Direct methods    -
  Virtual methods   -
  source_file_idx   : 32700 (ModalSystemBarsModule.kt)

Class #7321            -
  Class descriptor  : 'Lexpo/modules/notifications/ModuleNotFoundException;'
  Direct methods    -
    #0              : (in Lexpo/modules/notifications/ModuleNotFoundException;)
      name          : '<init>'
      type          : '()V'
`

test("dexState reads the target's own constructor, never the next class's", () => {
  assert.equal(TARGET_CLASS, 'expo.modules.modalsystembars.ModalSystemBarsModule')
  assert.deepEqual(dexState(CONTROL_DEX), { class: true, constructor: true })
  assert.deepEqual(dexState(MUTANT_DEX), { class: true, constructor: false })
  assert.deepEqual(dexState(MUTANT_DEX.replace(/ModalSystemBarsModule/g, 'Gone')), {
    class: false,
    constructor: false,
  })
})

const ACCESSIBILITY_DEX = CONTROL_DEX.split('Class #7321')[0].replaceAll(
  TARGET_CLASS.replaceAll('.', '/'),
  RETAINED_CONTROL_CLASS.replaceAll('.', '/')
)
const STOCK_APK = CONTROL_DEX + ACCESSIBILITY_DEX
const MUTANT_APK = MUTANT_DEX + ACCESSIBILITY_DEX

test('the pair keeps the target class and removes only its no-argument constructor', () => {
  const stock = apkReflectionState(STOCK_APK)
  const mutant = apkReflectionState(MUTANT_APK)
  assert.deepEqual(verifyReflectionPair(stock, mutant), {
    targetClass: TARGET_CLASS,
    retainedControlClass: RETAINED_CONTROL_CLASS,
    stock,
    mutant,
  })
  assert.deepEqual(
    [stock.target, mutant.target, stock.retainedControl, mutant.retainedControl],
    [
      { class: true, constructor: true, publicConstructor: true },
      { class: true, constructor: false, publicConstructor: false },
      { class: true, constructor: true, publicConstructor: true },
      { class: true, constructor: true, publicConstructor: true },
    ]
  )
})

test('rejects a production defect, unmutated stock, a missing target class or a lost unrelated constructor', () => {
  const privateTarget = STOCK_APK.replace(
    '0x10001 (PUBLIC CONSTRUCTOR)',
    '0x10002 (PRIVATE CONSTRUCTOR)'
  )
  for (const [stock, mutant, expected] of [
    [MUTANT_APK, MUTANT_APK, /cx06_stock_constructor_missing_or_not_public/],
    [privateTarget, MUTANT_APK, /cx06_stock_constructor_missing_or_not_public/],
    [STOCK_APK, STOCK_APK, /cx06_mutant_still_has_target_constructor/],
    [STOCK_APK, privateTarget, /cx06_mutant_still_has_target_constructor/],
    [STOCK_APK, ACCESSIBILITY_DEX, /cx06_mutant_removed_target_class/],
    [STOCK_APK, MUTANT_DEX, /cx06_unrelated_constructor_missing_or_not_public/],
    [CONTROL_DEX, MUTANT_APK, /cx06_unrelated_constructor_missing_or_not_public/],
  ]) {
    assert.throws(
      () => verifyReflectionPair(apkReflectionState(stock), apkReflectionState(mutant)),
      expected
    )
  }
})

test('refuses duplicate target or control class descriptors across DEX entries', () => {
  assert.throws(
    () => apkReflectionState(STOCK_APK + MUTANT_DEX),
    /cx06_dex_class_not_unique:.*ModalSystemBarsModule/
  )
  assert.throws(
    () => apkReflectionState(MUTANT_APK + ACCESSIBILITY_DEX),
    /cx06_dex_class_not_unique:.*AccessibilityFocusModule/
  )
})

test('requires the same packaged application and version with debug enabled on both artifacts', () => {
  const badging =
    "package: name='com.couturecast.app' versionCode='6'\napplication-debuggable\n"
  assert.deepEqual(verifyApkBadgings(badging, badging), {
    packageId: 'com.couturecast.app',
    versionCode: '6',
  })
  assert.throws(
    () => verifyApkBadgings(badging, badging.replace('application-debuggable', '')),
    /cx06_expected_debuggable_app_required/
  )
  assert.throws(
    () =>
      verifyApkBadgings(
        badging,
        badging.replace('couturecast.app', 'couturecast.story68')
      ),
    /cx06_expected_debuggable_app_required/
  )
  assert.throws(
    () =>
      verifyApkBadgings(badging, badging.replace("versionCode='6'", "versionCode='7'")),
    /cx06_apk_versions_differ/
  )
})

// P3-2 (Antigravity r8): a harness that copies android/ alone gets a named error, not a
// createRequire stack.
test('an android copy without its app root fails with a named error', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'couture-cx06-root-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  assert.throws(
    () => expoModulesCoreRules(root),
    /cx06_app_root_missing: .* has no package\.json/
  )
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"copy"}')
  assert.throws(
    () => expoModulesCoreRules(root),
    /cx06_app_root_missing: no node_modules above .* has expo-modules-core/
  )
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(root, 'node_modules'))
  assert.match(
    expoModulesCoreRules(root),
    /expo-modules-core\/android\/proguard-rules\.pro$/
  )
})
