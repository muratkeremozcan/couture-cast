// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { command, runPlan } from '../lib/ci-command-plan.mjs'
import { nativeBuildCommand, prebuildArgs } from '../lib/story68-native-build.mjs'
import { story68PublicFixture } from '../lib/story68-public-build-env.mjs'
import { LEGACY_IOS_SHAS, legacyArtifactContext } from './ios-legacy-artifact.mjs'
import { baseCheckoutPlan } from './upgrade-builds.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const scheme = 'CoutureCastStory68'

/**
 * Compile the pinned source with the current runner's Xcode 26 simulator SDK. This
 * build uses the public fixture alone and has no owned runtime or simulator.
 */
export function legacyCompilePlan({ role, worktree, fixture, output, publicBuildEnv }) {
  if (!Object.hasOwn(LEGACY_IOS_SHAS, role)) throw new Error('ios_legacy_role_required')
  const mobile = path.join(worktree, 'apps/mobile')
  const ios = path.join(mobile, 'ios')
  const derivedData = path.join(ios, 'build-legacy')
  const env = {
    ...publicBuildEnv,
    CI: '1',
    EXPO_NO_GIT_STATUS: '1',
    EXPO_NO_DOTENV: '1',
    COUTURE_CONFIG_NO_ENV_FILES: '1',
  }
  const build = nativeBuildCommand({
    platform: 'ios',
    configuration: 'Release',
    scheme,
    derivedData,
  })
  const app = path.join(
    derivedData,
    'Build/Products/Release-iphonesimulator',
    scheme + '.app'
  )
  return [
    ...baseCheckoutPlan({ sha: LEGACY_IOS_SHAS[role], dir: worktree }),
    command('npx', ['--no-install', 'expo', ...prebuildArgs('ios', { clean: true })], {
      cwd: mobile,
      env,
    }),
    command('pod', ['install'], { cwd: ios }),
    command(build.binary, build.args, { cwd: ios, env }),
    command(process.execPath, [
      'scripts/ci/ios-legacy-artifact.mjs',
      'record',
      role,
      worktree,
      app,
      fixture,
      output,
    ]),
  ]
}

function main(role) {
  const env = process.env
  if (
    process.platform !== 'darwin' ||
    env.GITHUB_ACTIONS !== 'true' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    !path.isAbsolute(env.RUNNER_TEMP ?? '')
  )
    throw new Error('ios_legacy_disposable_compiler_required')
  if (!Object.hasOwn(LEGACY_IOS_SHAS, role)) throw new Error('ios_legacy_role_required')
  legacyArtifactContext({ env, cwd: root })
  const temp = path.join(env.RUNNER_TEMP, 'ios-legacy')
  const fixture = path.join(temp, 'public-build-env.json')
  const { publicBuildEnv } = story68PublicFixture(env)
  return runPlan(
    legacyCompilePlan({
      role,
      worktree: path.join(temp, 'source'),
      fixture,
      output: path.join(temp, 'artifact'),
      publicBuildEnv,
    }),
    { cwd: root }
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
)
  process.exitCode = main(process.argv[2])
