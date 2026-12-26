// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c (PR 350 run 46964159053): a Maven Central 429 sent the Robolectric unit-test build to
// scripts/ci/gradle-resolution-retry.mjs, whose mirror init script
// (scripts/ci/gradle/maven-central-mirror.init.gradle) added a project repository, and the build's
// settings (FAIL_ON_PROJECT_REPOS) refused it: the retry failed in half a second. This suite runs
// the init script under real Gradle against one tiny Java build per repositories mode and requires
// each to configure, with the mirror asked first wherever repositories are declared. Every CI
// runner that runs it has Gradle; only a machine without Gradle skips it, and on CI a missing
// Gradle fails.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const INIT_SCRIPT = fileURLToPath(
  new URL('./gradle/maven-central-mirror.init.gradle', import.meta.url)
)
const GRADLE = process.env.GRADLE_BIN ?? 'gradle'
const hasGradle =
  spawnSync(GRADLE, ['--version'], { encoding: 'utf8', timeout: 120_000 }).status === 0
const MIRROR = 'MavenCentralMirror'
const ROBOLECTRIC_MIRROR = 'https://maven-central.storage-download.googleapis.com/maven2/'
const CENTRAL = 'https://repo.maven.apache.org/maven2/'

/** A Java build whose settings use `mode`; PREFER_PROJECT declares its repositories in the project. */
function fixture(mode) {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), `cc615c-gradle-${mode.toLowerCase()}-`)
  )
  const settingsRepositories =
    mode === 'PREFER_PROJECT' ? '' : 'repositories { mavenCentral() }'
  fs.writeFileSync(
    path.join(dir, 'settings.gradle'),
    [
      'dependencyResolutionManagement {',
      `  repositoriesMode.set(RepositoriesMode.${mode})`,
      `  ${settingsRepositories}`,
      '}',
      "rootProject.name = 'mirror-fixture'",
      'gradle.settingsEvaluated { s ->',
      "  println 'SETTINGS_REPOS=' + s.dependencyResolutionManagement.repositories*.name.join(',')",
      '}',
    ].join('\n')
  )
  fs.writeFileSync(
    path.join(dir, 'build.gradle'),
    [
      "plugins { id 'java' }",
      mode === 'PREFER_PROJECT' ? 'repositories { mavenCentral() }' : '',
      "tasks.register('printRepositories') {",
      '  def names = project.repositories*.name.join(",")',
      "  doLast { println 'PROJECT_REPOS=' + names }",
      '}',
      // Story 6.15c (PR 350 run 46983005357): what the init script tells Robolectric, which
      // downloads its Android runtime inside the test JVM. The project names Maven Central itself,
      // late, as the Android plugin applies `testOptions`: main run 51862835626 kept that address
      // on every retry.
      'afterEvaluate {',
      `  tasks.named("test") { systemProperty 'robolectric.dependency.repo.url', '${CENTRAL}' }`,
      '}',
      "tasks.register('printRobolectricRepo') {",
      "  dependsOn 'test'",
      '  def props = tasks.named("test").get().systemProperties',
      "  doLast { println 'ROBOLECTRIC_REPO=' + [props['robolectric.dependency.repo.url'], props['robolectric.dependency.repo.id']].findAll().join(',') }",
      '}',
    ].join('\n')
  )
  return dir
}

function configure(
  dir,
  withInit = true,
  { pluginPortal, task = 'printRepositories' } = {}
) {
  return spawnSync(
    GRADLE,
    [
      '-p',
      dir,
      ...(withInit ? ['--init-script', INIT_SCRIPT] : []),
      '--offline',
      ...(pluginPortal
        ? [`-Dorg.gradle.internal.plugins.portal.url.override=${pluginPortal}`]
        : []),
      '--console=plain',
      '-q',
      task,
    ],
    { encoding: 'utf8', timeout: 300_000 }
  )
}
const line = (output, key) =>
  (new RegExp(`^${key}=(.*)$`, 'm').exec(output)?.[1] ?? '').split(',').filter(Boolean)

describe(
  'the Maven Central mirror init script under Gradle',
  { skip: !hasGradle && !process.env.CI && 'no Gradle on this machine' },
  () => {
    test('CI has Gradle to run this suite', () => {
      assert.ok(hasGradle, `${GRADLE} --version failed`)
    })

    for (const mode of ['FAIL_ON_PROJECT_REPOS', 'PREFER_SETTINGS']) {
      test(`${mode}: the build configures, the settings ask the mirror first, no project repository is added`, () => {
        const dir = fixture(mode)
        try {
          const run = configure(dir)
          assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
          assert.deepEqual(line(run.stdout, 'SETTINGS_REPOS'), [MIRROR, 'MavenRepo'])
          assert.deepEqual(line(run.stdout, 'PROJECT_REPOS'), [])
        } finally {
          fs.rmSync(dir, { recursive: true, force: true })
        }
      })
    }

    test('PREFER_PROJECT: the project repositories ask the mirror first', () => {
      const dir = fixture('PREFER_PROJECT')
      try {
        const run = configure(dir)
        assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
        assert.deepEqual(line(run.stdout, 'PROJECT_REPOS'), [MIRROR, 'MavenRepo'])
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    })

    // Story 6.15c (PR 350 run 46983005357): a Maven Central 429 inside Robolectric's runtime
    // fetch failed the accessibility-focus unit tests; every Test task now sends that fetch to
    // the mirror, in every repositories mode.
    for (const mode of ['FAIL_ON_PROJECT_REPOS', 'PREFER_SETTINGS', 'PREFER_PROJECT']) {
      test(`${mode}: every Test task sends Robolectric's runtime download to the mirror`, () => {
        const dir = fixture(mode)
        try {
          const run = configure(dir, true, { task: 'printRobolectricRepo' })
          assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
          assert.deepEqual(line(run.stdout, 'ROBOLECTRIC_REPO'), [
            ROBOLECTRIC_MIRROR,
            MIRROR,
          ])
        } finally {
          fs.rmSync(dir, { recursive: true, force: true })
        }
      })
    }

    test('the fixtures configure without the init script too, so the script is what is under test', () => {
      const dir = fixture('FAIL_ON_PROJECT_REPOS')
      try {
        const run = configure(dir, false)
        assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
        assert.deepEqual(line(run.stdout, 'SETTINGS_REPOS'), ['MavenRepo'])
        const tested = configure(dir, false, { task: 'printRobolectricRepo' })
        assert.equal(tested.status, 0, `${tested.stdout}\n${tested.stderr}`)
        assert.deepEqual(line(tested.stdout, 'ROBOLECTRIC_REPO'), [CENTRAL])
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    })

    test('resolves a portal-only marker through the implicit Gradle Plugin Portal offline', (t) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc615d-gradle-implicit-portal-'))
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
      const portal = path.join(dir, 'portal')
      const plugin = 'fixture.portal.only'
      const version = '1.0.0'
      const implementation = path.join(portal, 'fixture/portal/implementation', version)
      const marker = path.join(
        portal,
        'fixture/portal/only',
        `${plugin}.gradle.plugin`,
        version
      )

      // Gradle still creates its default repository. Its URL alone points at a fresh
      // file-backed portal, so a Central mirror cannot resolve this marker or artifact.
      const pom = (group, artifact, body = '') => `<project>
        <modelVersion>4.0.0</modelVersion><groupId>${group}</groupId>
        <artifactId>${artifact}</artifactId><version>${version}</version>${body}
      </project>`
      fs.mkdirSync(implementation, { recursive: true })
      fs.mkdirSync(marker, { recursive: true })
      fs.writeFileSync(
        path.join(marker, `${plugin}.gradle.plugin-${version}.pom`),
        pom(
          plugin,
          `${plugin}.gradle.plugin`,
          `<packaging>pom</packaging><dependencies><dependency>
             <groupId>fixture.portal</groupId><artifactId>implementation</artifactId>
             <version>${version}</version>
           </dependency></dependencies>`
        )
      )
      fs.writeFileSync(
        path.join(implementation, `implementation-${version}.pom`),
        pom('fixture.portal', 'implementation')
      )
      const descriptors = path.join(dir, 'META-INF/gradle-plugins')
      fs.mkdirSync(descriptors, { recursive: true })
      fs.writeFileSync(
        path.join(descriptors, `${plugin}.properties`),
        'implementation-class=fixture.portal.UnappliedPlugin\n'
      )
      const jar = process.env.JAVA_HOME
        ? path.join(process.env.JAVA_HOME, 'bin', 'jar')
        : 'jar'
      const archive = spawnSync(
        jar,
        [
          '--create',
          '--file',
          path.join(implementation, `implementation-${version}.jar`),
          '-C',
          dir,
          'META-INF',
        ],
        { encoding: 'utf8', timeout: 10_000 }
      )
      assert.equal(archive.status, 0, `${archive.error ?? ''}\n${archive.stderr}`)
      fs.writeFileSync(
        path.join(dir, 'settings.gradle'),
        "rootProject.name = 'implicit-portal'\n"
      )
      // apply false resolves the plugin marker and classpath. It never loads the class.
      fs.writeFileSync(
        path.join(dir, 'build.gradle'),
        `plugins { id '${plugin}' version '${version}' apply false }\n`
      )
      const options = { pluginPortal: pathToFileURL(portal + path.sep), task: 'help' }
      const baseline = configure(dir, false, options)
      assert.equal(baseline.status, 0, `${baseline.stdout}\n${baseline.stderr}`)
      const retry = configure(dir, true, options)
      assert.equal(retry.status, 0, `${retry.stdout}\n${retry.stderr}`)
    })

    test('keeps explicit exclusive plugin content without adding a buildscript repository', (t) => {
      const dir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'cc615d-gradle-exclusive-portal-')
      )
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
      fs.writeFileSync(
        path.join(dir, 'settings.gradle'),
        [
          'pluginManagement {',
          '  repositories {',
          '    gradlePluginPortal()',
          '    exclusiveContent {',
          "      forRepository { mavenCentral { name = 'RobolectricOnly' } }",
          "      filter { includeGroup 'org.robolectric' }",
          '    }',
          '  }',
          '}',
          "rootProject.name = 'exclusive-portal'",
          'gradle.settingsEvaluated { s ->',
          "  println 'PLUGIN_REPOS=' + s.pluginManagement.repositories*.name.join(',')",
          "  println 'PLUGIN_URLS=' + s.pluginManagement.repositories*.url.join(',')",
          '}',
        ].join('\n')
      )
      fs.writeFileSync(path.join(dir, 'build.gradle'), "plugins { id 'java' }\n")
      const baseline = configure(dir, false, { task: 'help' })
      const retry = configure(dir, true, { task: 'help' })
      assert.equal(baseline.status, 0, `${baseline.stdout}\n${baseline.stderr}`)
      assert.equal(retry.status, 0, `${retry.stdout}\n${retry.stderr}`)
      assert.deepEqual(line(retry.stdout, 'PLUGIN_REPOS'), [
        'Gradle Central Plugin Repository',
        'RobolectricOnly',
      ])
      assert.deepEqual(
        line(retry.stdout, 'PLUGIN_URLS'),
        line(baseline.stdout, 'PLUGIN_URLS')
      )
    })

    test('late settings credentials stay on the original public Central endpoint', (t) => {
      const dir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'cc615d-gradle-late-settings-auth-')
      )
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
      fs.writeFileSync(
        path.join(dir, 'settings.gradle'),
        [
          "rootProject.name = 'late-settings-auth'",
          "dependencyResolutionManagement { repositories { mavenCentral { name = 'OriginalCentral' } } }",
          'gradle.settingsEvaluated { s ->',
          '  def repos = s.dependencyResolutionManagement.repositories',
          "  def original = repos.getByName('OriginalCentral')",
          "  original.credentials { username = 'fixture'; password = 'fixture' }",
          "  println 'AUTH_ENDPOINT=' + original.url",
          "  println 'AUTH_CONFIGURED=' + original.configuredCredentials.isPresent()",
          "  def mirror = repos.getByName('MavenCentralMirror')",
          "  println 'MIRROR_ENDPOINT=' + mirror.url",
          "  println 'MIRROR_AUTH_CONFIGURED=' + mirror.configuredCredentials.isPresent()",
          '}',
        ].join('\n')
      )
      fs.writeFileSync(path.join(dir, 'build.gradle'), "plugins { id 'java' }\n")
      const retry = configure(dir, true, { task: 'help' })
      assert.equal(retry.status, 0, `${retry.stdout}\n${retry.stderr}`)
      assert.deepEqual(line(retry.stdout, 'AUTH_ENDPOINT'), [CENTRAL])
      assert.deepEqual(line(retry.stdout, 'AUTH_CONFIGURED'), ['true'])
      assert.deepEqual(line(retry.stdout, 'MIRROR_ENDPOINT'), [ROBOLECTRIC_MIRROR])
      assert.deepEqual(line(retry.stdout, 'MIRROR_AUTH_CONFIGURED'), ['false'])
    })

    test('late project credentials stay separate from the project mirror', (t) => {
      const dir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'cc615d-gradle-late-project-auth-')
      )
      t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
      fs.writeFileSync(
        path.join(dir, 'settings.gradle'),
        "rootProject.name = 'late-project-auth'\n"
      )
      fs.writeFileSync(
        path.join(dir, 'build.gradle'),
        [
          "plugins { id 'java' }",
          "repositories { mavenCentral { name = 'OriginalCentral' } }",
          "def probe = configurations.create('authProbe')",
          "dependencies { authProbe files('build.gradle') }",
          'probe.incoming.beforeResolve {',
          "  def original = repositories.getByName('OriginalCentral')",
          "  original.credentials { username = 'fixture'; password = 'fixture' }",
          "  println 'AUTH_ENDPOINT=' + original.url",
          "  println 'AUTH_CONFIGURED=' + original.configuredCredentials.isPresent()",
          "  def mirror = repositories.getByName('MavenCentralMirror')",
          "  println 'MIRROR_AUTH_CONFIGURED=' + mirror.configuredCredentials.isPresent()",
          '}',
          'probe.resolve()',
        ].join('\n')
      )
      const retry = configure(dir, true, { task: 'help' })
      assert.equal(retry.status, 0, `${retry.stdout}\n${retry.stderr}`)
      assert.deepEqual(line(retry.stdout, 'AUTH_ENDPOINT'), [CENTRAL])
      assert.deepEqual(line(retry.stdout, 'AUTH_CONFIGURED'), ['true'])
      assert.deepEqual(line(retry.stdout, 'MIRROR_AUTH_CONFIGURED'), ['false'])
    })
  }
)
