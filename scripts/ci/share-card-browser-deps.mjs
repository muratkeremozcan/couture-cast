import fs from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'

/** The one script CI installs Ubuntu packages through; see its header. */
export const APT_INSTALL_SCRIPT = 'scripts/ci/apt-install.sh'

const sourceLine = /^[\t ]*(?:URIs:|deb(?:-src)?\s)/
const azureArchive = /https?:\/\/azure\.archive\.ubuntu\.com\/ubuntu(?=[/\s]|$)/g
const runnerMirrorList = /mirror\+file:\/etc\/apt\/apt-mirrors\.txt(?=\s|$)/g
const officialArchive = /https?:\/\/archive\.ubuntu\.com\/ubuntu(?=[/\s]|$)/

/** Keep suites, components, keyrings, security sources and third-party repositories intact. */
export function officialUbuntuSource(text) {
  return text
    .split('\n')
    .map((line) =>
      sourceLine.test(line)
        ? line
            .replace(azureArchive, 'https://archive.ubuntu.com/ubuntu')
            .replace(runnerMirrorList, 'https://archive.ubuntu.com/ubuntu')
        : line
    )
    .join('\n')
}

/** Restore the runner's source files after success, installation failure or its deadline. */
export async function provisionShareCardBrowsers({
  platform,
  architecture,
  githubActions,
  osRelease,
  browsers = ['chromium'],
  files,
  readSource,
  writeSource,
  install,
}) {
  if (
    platform !== 'linux' ||
    architecture !== 'x64' ||
    githubActions !== 'true' ||
    !/^ID=(?:ubuntu|"ubuntu")\s*$/m.test(osRelease)
  )
    throw new Error('owned_ubuntu_browser_runner_required')
  const plans = await Promise.all(
    files.map(async (file) => {
      const before = await readSource(file)
      return { file, before, after: officialUbuntuSource(before) }
    })
  )
  if (
    !plans.some(({ after }) =>
      after
        .split('\n')
        .some((line) => sourceLine.test(line) && officialArchive.test(line))
    )
  ) {
    // Name every active source line, so a runner image with a new archive layout can be told
    // apart from a broken one (main run 43680002723 all-1 refused with no detail). The mask runs
    // to the authority's last `@`, the credential separator APT reads, whatever the userinfo
    // holds (`?` and `#` included).
    const active = plans.flatMap(({ file, before }) =>
      before
        .split('\n')
        .filter((line) => sourceLine.test(line))
        .map((line) => `${file}: ${line.trim().replace(/\/\/[^/\s]*@/g, '//***@')}`)
    )
    throw new Error(
      `official_ubuntu_archive_required: ${active.length ? active.join('; ') : 'no active apt source line'}`
    )
  }

  // The three-engine browser job uses the runner's signed Ubuntu sources. In run 46425048598
  // its forced archive timed out while the same runner image provisioned WebKit from Azure.
  if (browsers.length === 3) return install()

  const touched = []
  const cleanup = []
  let failure
  try {
    for (const plan of plans.filter(({ before, after }) => before !== after)) {
      touched.push(plan)
      await writeSource(plan.file, plan.after)
    }
    await install()
  } catch (error) {
    failure = error
  } finally {
    for (const plan of touched.reverse()) {
      try {
        await writeSource(plan.file, plan.before)
      } catch (error) {
        cleanup.push(error)
      }
    }
  }
  if (cleanup.length)
    throw new AggregateError(
      [...(failure ? [failure] : []), ...cleanup],
      'browser_dependency_source_restore_failed'
    )
  if (failure) throw failure
}

/**
 * Use the installed lockfile-matched Playwright CLI; OS browser versions are independent.
 *
 * The browsers' system packages come through apt-install.sh, which configures apt's own retries
 * and runs the install again after 15, 30, 60 and 120 s: an Ubuntu mirror mid-sync serves index
 * files of the wrong size ("Mirror sync in progress?"), and the runner's resolver once failed for
 * five minutes (2026-11-11). The browsers themselves then download through the pinned CLI. The
 * provisioning step's `timeout-minutes` bounds both.
 */
export function installPinnedPlaywrightBrowsers({
  run = spawnSync,
  node = process.execPath,
  cli = createRequire(import.meta.url).resolve('@playwright/test/cli'),
  browsers = ['chromium', 'firefox', 'webkit'],
} = {}) {
  if (
    !Array.isArray(browsers) ||
    !['chromium', 'chromium,firefox,webkit'].includes(browsers.join(','))
  )
    throw new Error('browser_dependency_engine_selection_required')
  const packages = run('bash', [APT_INSTALL_SCRIPT, '--playwright', ...browsers], {
    stdio: 'inherit',
  })
  if (packages.error || packages.status !== 0)
    throw new Error('browser_dependency_install_failed')
  const download = run(node, [cli, 'install', ...browsers], { stdio: 'inherit' })
  if (download.error || download.status !== 0)
    throw new Error('browser_dependency_download_failed')
}

export function shareCardBrowserEngines(args) {
  if (!args.length) return ['chromium', 'firefox', 'webkit']
  if (args.length === 1 && args[0] === '--chromium-only') return ['chromium']
  throw new Error('browser_dependency_engine_selection_required')
}

async function main() {
  const browsers = shareCardBrowserEngines(process.argv.slice(2))
  if (
    process.platform !== 'linux' ||
    process.arch !== 'x64' ||
    process.env.GITHUB_ACTIONS !== 'true'
  )
    throw new Error('owned_ubuntu_browser_runner_required')
  const apt = '/etc/apt'
  const files = []
  try {
    if ((await fs.lstat(path.join(apt, 'sources.list'))).isFile())
      files.push(path.join(apt, 'sources.list'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  for (const entry of await fs.readdir(path.join(apt, 'sources.list.d'), {
    withFileTypes: true,
  }))
    if (entry.isFile() && /\.(sources|list)$/.test(entry.name))
      files.push(path.join(apt, 'sources.list.d', entry.name))
  await provisionShareCardBrowsers({
    platform: process.platform,
    architecture: process.arch,
    githubActions: process.env.GITHUB_ACTIONS,
    osRelease: await fs.readFile('/etc/os-release', 'utf8'),
    browsers,
    files,
    readSource: (file) => fs.readFile(file, 'utf8'),
    writeSource: async (file, value) => {
      const result = spawnSync('sudo', ['-n', 'tee', file], {
        input: value,
        stdio: ['pipe', 'ignore', 'pipe'],
        timeout: 10000,
      })
      if (result.error || result.status !== 0)
        throw new Error('browser_dependency_source_write_failed')
    },
    install: () => installPinnedPlaywrightBrowsers({ browsers }),
  })
  console.log(
    browsers.length === 3
      ? 'Pinned browser dependencies installed from the runner APT sources.'
      : 'Pinned browser dependencies installed within the bounded provisioning step; original APT sources restored.'
  )
}

if (
  process.argv[1] &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url
)
  await main()
