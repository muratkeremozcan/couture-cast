// Learning path Step 54: Complimentary full access (CI apt retries).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-54-complimentary-full-access
// Learning path Step 58: Production status and nightly health.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-58-production-status-and-nightly-health
// Learning path Step 118: GitHub Actions cache budget (the bounded install and fallback mirror).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// CI installs Ubuntu packages in one place, scripts/ci/apt-install.sh. Its calls (apt-get, apt with
// a verb, dpkg -i, Playwright's dependency installer) may appear nowhere else under .github or
// scripts, nor in a package.json script, except in the reviewed ALLOWLIST below. The search is
// plain text, line by line, so a new line anywhere fails until it goes through the script or is
// reviewed into the list, however a workflow would reach it.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const repository = fileURLToPath(new URL('../../', import.meta.url))
const SCRIPT = 'scripts/ci/apt-install.sh'
// Any whole-word mention of the package tools, however it is spelled around them (`sudo apt -y
// install`, `spawnSync('apt', ['install'])`), and Playwright's package installer. `apt-install.sh`
// is not a mention: a hyphen joins it to the rest of the name.
const APT_CALL = new RegExp(
  [
    String.raw`(?<![\w-])(?:apt|apt-get|aptitude|dpkg)(?![\w-])`,
    'install-deps',
    '--with-deps',
  ].join('|')
)

/** Files allowed to name those calls, and why. */
const ALLOWLIST = {
  [SCRIPT]: 'the one place CI installs Ubuntu packages',
  'scripts/ci/apt-install.test.mjs': 'this guard: its pattern and its red cases',
  'scripts/ci/share-card-browser-deps.mjs':
    'points /etc/apt sources at the official archive and restores them; installs through apt-install.sh',
  'scripts/ci/share-card-browser-deps.test.mjs':
    'asserts the share-card workflows run no direct Playwright package install',
}

const tracked = () =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repository,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean)

/**
 * Every hit outside the allowlist, as `file:line: text`, and every allowlisted file without a hit.
 *
 * @param {string[]} files
 * @param {(file: string) => string} read
 */
function inventory(files, read) {
  const hits = []
  const listed = new Set()
  for (const file of files) {
    if (/(?:^|\/)package\.json$/.test(file) && !file.includes('node_modules/')) {
      for (const [name, body] of Object.entries(JSON.parse(read(file)).scripts ?? {}))
        if (APT_CALL.test(String(body))) hits.push(`${file} scripts.${name}: ${body}`)
      continue
    }
    if (!/^(?:\.github|scripts)\//.test(file)) continue
    read(file)
      .split('\n')
      .forEach((line, index) => {
        if (!APT_CALL.test(line)) return
        if (file in ALLOWLIST) listed.add(file)
        else hits.push(`${file}:${index + 1}: ${line.trim()}`)
      })
  }
  const stale = Object.keys(ALLOWLIST).filter((file) => !listed.has(file))
  return { hits, stale }
}

/** The repository with `changes` applied. */
function repoWith(changes = {}) {
  const files = [...new Set([...tracked(), ...Object.keys(changes)])]
  const read = (file) =>
    file in changes ? changes[file] : readFileSync(path.join(repository, file), 'utf8')
  return inventory(files, read)
}

const original = (file) => readFileSync(path.join(repository, file), 'utf8')

describe('CI installs Ubuntu packages only through apt-install.sh', () => {
  test('no other file under .github or scripts, and no package.json script, names an apt call', () => {
    assert.deepEqual(repoWith(), { hits: [], stale: [] })
  })

  test('the allowlist is pinned', () => {
    assert.deepEqual(Object.keys(ALLOWLIST).sort(), [
      'scripts/ci/apt-install.sh',
      'scripts/ci/apt-install.test.mjs',
      'scripts/ci/share-card-browser-deps.mjs',
      'scripts/ci/share-card-browser-deps.test.mjs',
    ])
  })

  test('an apt line added to a workflow fails', () => {
    const file = '.github/workflows/pr-checks.yml'
    const { hits } = repoWith({
      [file]: `${original(file)}# sudo apt-get install -y jq\n`,
    })
    assert.equal(hits.length, 1)
    assert.match(
      hits[0],
      /^\.github\/workflows\/pr-checks\.yml:\d+: # sudo apt-get install -y jq$/
    )
  })

  test('an apt line added to install-dependencies.sh fails', () => {
    const file = 'scripts/ci/install-dependencies.sh'
    const { hits } = repoWith({ [file]: `${original(file)}sudo apt-get install -y jq\n` })
    assert.equal(hits.length, 1)
    assert.match(
      hits[0],
      /^scripts\/ci\/install-dependencies\.sh:\d+: sudo apt-get install -y jq$/
    )
  })

  test('a Node script that runs the Playwright package installer itself fails', () => {
    const { hits } = repoWith({
      'scripts/zz-install.mjs':
        "spawnSync('npx', ['playwright', 'install-deps', 'chromium'])\n",
    })
    assert.deepEqual(hits, [
      "scripts/zz-install.mjs:1: spawnSync('npx', ['playwright', 'install-deps', 'chromium'])",
    ])
  })

  test('apt with options before its verb, and apt as a quoted Node argument, fail', () => {
    assert.deepEqual(
      repoWith({
        '.github/workflows/zz-probe.yml':
          'jobs:\n  b:\n    steps:\n      - run: sudo apt -y install jq\n',
        'scripts/zz-install.mjs': "spawnSync('sudo', ['apt', 'install', '-y', 'jq'])\n",
        'scripts/zz-other.mjs': 'spawnSync("dpkg", ["--configure", "-a"])\n',
      }).hits.sort(),
      [
        '.github/workflows/zz-probe.yml:4: - run: sudo apt -y install jq',
        "scripts/zz-install.mjs:1: spawnSync('sudo', ['apt', 'install', '-y', 'jq'])",
        'scripts/zz-other.mjs:1: spawnSync("dpkg", ["--configure", "-a"])',
      ]
    )
  })

  test("the script's own name is not a mention", () => {
    assert.deepEqual(
      repoWith({
        'scripts/zz-entry.sh': 'bash scripts/ci/apt-install.sh --playwright chromium\n',
      }).hits,
      []
    )
  })

  test('a package.json script that installs packages fails', () => {
    const manifest = JSON.parse(original('package.json'))
    manifest.scripts['zz:deps'] = 'sudo dpkg -i ./package.deb'
    assert.deepEqual(repoWith({ 'package.json': JSON.stringify(manifest) }).hits, [
      'package.json scripts.zz:deps: sudo dpkg -i ./package.deb',
    ])
  })

  test('an allowlisted file that no longer names an apt call fails, so the list stays exact', () => {
    assert.deepEqual(
      repoWith({ 'scripts/ci/share-card-browser-deps.test.mjs': '// gone\n' }).stale,
      ['scripts/ci/share-card-browser-deps.test.mjs']
    )
  })

  // Story CC-8.15 replaced "the script never signals or times out anything: the step timeout
  // bounds it". The script now holds itself to APT_INSTALL_BUDGET_SECONDS, so it does bound its
  // attempts; what must hold is that apt and dpkg get SIGTERM first (they release their locks on
  // it) and SIGKILL only after a grace period, and that the script signals nothing else.
  test('the script bounds attempts only through timeout -s TERM -k, and signals nothing else', () => {
    const code = original(SCRIPT)
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
    // Every line that names timeout or gtimeout, however it is spelled around it (`sudo timeout`,
    // `(timeout ...)`, `if ! timeout ...`), is one of these two: the probe and the one bounded call
    // (8.15-review.md H4.2: a filtered list let a SIGKILL-first call through).
    assert.deepEqual(
      code.filter((line) => /\bg?timeout\b/.test(line)).map((line) => line.trim()),
      [
        'if command -v timeout >/dev/null 2>&1; then have_timeout=true; fi',
        'if $have_timeout; then timeout -s TERM -k "$grace" "$left" "$@"; else "$@"; fi',
      ]
    )
    const body = code.join('\n')
    assert.doesNotMatch(body, /\bkill\b|\bpkill\b|\bkillall\b/)
    // The two EXIT traps: restore apt's config (CI Playwright), and restore it and delete the
    // fallback sources copy.
    assert.deepEqual(
      code.filter((line) => /\btrap\b/.test(line)).map((line) => line.trim()),
      [
        'trap \'write_apt_config "$config"\' EXIT',
        'trap \'write_apt_config "$config"; rm -rf -- "$fallback_dir"\' EXIT',
      ]
    )
  })
})

/**
 * Runs apt-install.sh with stub `sudo`, `npx` and `sleep` on PATH. `statuses` are the exit codes of
 * successive install commands (0 once they run out). Returns the exit status, the commands run,
 * the pauses taken and what was written to apt's configuration. With APT_INSTALL_ARCHIVES in
 * `env`, each recorded install also says how many package files that directory held.
 */
function runScript(
  args,
  {
    statuses = [],
    teeStatus = 0,
    pauses = '1 2',
    env = {},
    index = '',
    extraStubs = {},
    cuts = [],
  } = {}
) {
  const stubs = mkdtempSync(path.join(os.tmpdir(), 'apt-install-'))
  const stub = (name, body) => {
    const file = path.join(stubs, name)
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`)
    chmodSync(file, 0o755)
  }
  writeFileSync(path.join(stubs, 'statuses'), statuses.map(String).join('\n'))
  const next = `status=$(head -n 1 "${stubs}/statuses"); tail -n +2 "${stubs}/statuses" > "${stubs}/rest"; mv "${stubs}/rest" "${stubs}/statuses"; exit "\${status:-0}"`
  stub(
    'sudo',
    `[ "$1" = -n ] && shift
if [ "$1" = tee ]; then cat > "${stubs}/tee"; exit ${teeStatus}; fi
# held_bytes reads the package directory through sudo; the stand-in runs it as this user, or
# refuses when a test says sudo is unavailable.
if [ "$1" = find ]; then [ "\${SUDO_FIND_FAILS:-}" = 1 ] && exit 1; exec "$@"; fi
echo "sudo $*" >> "${stubs}/calls"
${next}`
  )
  const held =
    '${APT_INSTALL_ARCHIVES:+ holding $(find "$APT_INSTALL_ARCHIVES" -maxdepth 1 -name "*.deb" | wc -l | tr -d " ")}'
  // The installer records the apt settings it ran with, so a test sees what the install used.
  stub(
    'npx',
    `echo "npx $*${held}" >> "${stubs}/calls"\ncat "${stubs}/tee" >> "${stubs}/install-config" 2>/dev/null\necho "--" >> "${stubs}/install-config"\nsrc=$(sed -n 's/^Dir::Etc::sourcelist "\\(.*\\)";$/\\1/p' "${stubs}/tee" 2>/dev/null)\ncase "$src" in ''|/etc/*) ;; *) echo "$src" >> "${stubs}/sources-path"; cat "$src" >> "${stubs}/sources-seen"; list=$(sed -n 's/^URIs: mirror+file:\\(.*\\)$/\\1/p' "$src" | head -n 1); [ -n "$list" ] && cat "$list" >> "${stubs}/mirrors-seen";; esac\n${next}`
  )
  stub('sleep', `echo "$1" >> "${stubs}/sleeps"`)
  // `timeout`: records its bound, then either runs the command or, while `cuts` lasts, stands for
  // an attempt the bound cut: it leaves the package bytes a slow download had fetched by then
  // (partial and finished files) in APT_INSTALL_ARCHIVES and exits with the cut's status. A
  // 'run' entry lets that bounded command run.
  writeFileSync(
    path.join(stubs, 'cuts'),
    cuts
      .map((cut) =>
        cut === 'run' ? 'run' : `${cut.status ?? 124} ${cut.partial ?? 0} ${cut.deb ?? 0}`
      )
      .join('\n')
  )
  stub(
    'timeout',
    `echo "$*" >> "${stubs}/bounds"
[ "$1" = -s ] && [ "$3" = -k ] || { echo "unexpected timeout arguments: $*" >&2; exit 99; }
shift 5
cut=$(head -n 1 "${stubs}/cuts"); tail -n +2 "${stubs}/cuts" > "${stubs}/cuts.rest"; mv "${stubs}/cuts.rest" "${stubs}/cuts"
if [ -n "$cut" ] && [ "$cut" != run ]; then
  read -r status partial deb <<< "$cut"
  echo "cut $*" >> "${stubs}/calls"
  if [ -n "$APT_INSTALL_ARCHIVES" ]; then
    mkdir -p "$APT_INSTALL_ARCHIVES/partial"
    [ "$partial" -gt 0 ] && head -c "$partial" /dev/zero > "$APT_INSTALL_ARCHIVES/partial/slow_1.0_amd64.deb"
    [ "$deb" -gt 0 ] && head -c "$deb" /dev/zero > "$APT_INSTALL_ARCHIVES/done_1.0_amd64.deb"
  fi
  exit "$status"
fi
exec "$@"`
  )
  // A package file is named <package>_<version>_<architecture>.deb; one named broken_* is not
  // a readable archive. A <file>.control next to it gives control fields that differ from the
  // name. The package index is the `index` text.
  stub(
    'dpkg-deb',
    `[ -f "$2.control" ] && exec cat "$2.control"
f=$(basename "$2" .deb); IFS=_ read -r p v a <<< "$f"
[ "$p" = broken ] && exit 2
printf 'Package: %s\\nVersion: %s\\nArchitecture: %s\\n' "$p" "$v" "$a"`
  )
  for (const [name, body] of Object.entries(extraStubs)) stub(name, body)
  writeFileSync(path.join(stubs, 'index'), index)
  stub('apt-cache', `echo "apt-cache $*" >> "${stubs}/calls"\ncat "${stubs}/index"`)
  // Hashed in Node, so the tests do not depend on the host having sha256sum (older macOS).
  stub(
    'sha256sum',
    `exec "${process.execPath}" -e "const f=process.argv[1];process.stdout.write(require('crypto').createHash('sha256').update(require('fs').readFileSync(f)).digest('hex')+'  '+f+'\\\\n')" "$1"`
  )
  try {
    const result = spawnSync('bash', [path.join(repository, SCRIPT), ...args], {
      env: {
        PATH: `${stubs}:${process.env.PATH}`,
        APT_INSTALL_PAUSES: pauses,
        GITHUB_ACTIONS: '',
        // Hermetic on a Linux runner too: no fallback unless a test hands in a sources file.
        APT_INSTALL_UBUNTU_SOURCES: path.join(stubs, 'no-ubuntu-sources'),
        ...env,
      },
      encoding: 'utf8',
    })
    const read = (name) => {
      try {
        return readFileSync(path.join(stubs, name), 'utf8')
      } catch {
        return ''
      }
    }
    const lines = (name) => read(name).split('\n').filter(Boolean)
    return {
      status: result.status,
      calls: lines('calls'),
      sleeps: lines('sleeps'),
      config: read('tee'),
      installConfigs: read('install-config').split('--\n').filter(Boolean),
      bounds: lines('bounds'),
      sourcesSeen: read('sources-seen'),
      mirrorsSeen: read('mirrors-seen'),
      sourcesPath: read('sources-path').trim(),
      stdout: result.stdout,
      stderr: result.stderr,
    }
  } finally {
    rmSync(stubs, { recursive: true, force: true })
  }
}

/** Package index records, as `apt-cache show` prints them, for [package, version, arch, bytes]. */
const indexOf = (packages) =>
  packages
    .map(
      ([name, version, arch, bytes]) =>
        `Package: ${name}\nArchitecture: ${arch}\nVersion: ${version}\nFilename: pool/main/${name}_${version}_${arch}.deb\nSHA256: ${createHash('sha256').update(bytes).digest('hex')}\n`
    )
    .join('\n')

describe('apt-install.sh', () => {
  test("writes apt's own retries and timeouts before installing", () => {
    const { status, config } = runScript(['--playwright', 'chromium'])
    assert.equal(status, 0)
    assert.equal(
      config,
      'Acquire::Retries "5";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\n'
    )
  })

  test("runs Playwright's package installer again after each pause until it succeeds", () => {
    const { status, calls, sleeps } = runScript(['--playwright', 'chromium'], {
      statuses: [100, 100, 0],
    })
    assert.equal(status, 0)
    assert.deepEqual(
      calls,
      Array(3).fill('npx --no-install playwright install-deps chromium')
    )
    assert.deepEqual(sleeps, ['1', '2'])
  })

  test('CI Playwright uses signed Ubuntu sources through retries and restores selection on exit', () => {
    const { status, config, installConfigs } = runScript(['--playwright', 'webkit'], {
      env: { GITHUB_ACTIONS: 'true' },
      statuses: [100, 100, 7],
    })
    assert.equal(status, 7)
    assert.equal(installConfigs.length, 3)
    for (const used of installConfigs) {
      assert.match(
        used,
        /Dir::Etc::sourcelist "\/etc\/apt\/sources\.list\.d\/ubuntu\.sources";/
      )
      assert.match(used, /Dir::Etc::sourceparts "\/dev\/null";/)
    }
    assert.doesNotMatch(config, /Dir::Etc::source/)
  })

  test('gives up after the last pause with the last exit status', () => {
    const { status, calls, sleeps, stderr } = runScript(['--playwright', 'chromium'], {
      statuses: [100, 100, 7],
    })
    assert.equal(status, 7)
    assert.equal(calls.length, 3)
    assert.deepEqual(sleeps, ['1', '2'])
    assert.match(stderr, /failed 3 times; the last exit status was 7/)
  })

  test('installs Ubuntu packages with an index update first, and retries the pair', () => {
    const { status, calls } = runScript(['jq', 'curl'], { statuses: [100, 0, 0] })
    assert.equal(status, 0)
    assert.deepEqual(calls, [
      'sudo apt-get update',
      'sudo apt-get update',
      'sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends jq curl',
    ])
  })

  // browser-acceptance restores the package files of its last miss into this directory, so a
  // cache hit downloads none of them again.
  test('keeps downloaded package files in APT_INSTALL_ARCHIVES when it is set', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
    try {
      const archives = path.join(directory, 'ubuntu-packages')
      const { status, config, calls } = runScript(['--playwright', 'chromium'], {
        env: { APT_INSTALL_ARCHIVES: archives },
      })
      assert.equal(status, 0)
      assert.equal(
        config,
        `Acquire::Retries "5";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\nDir::Cache::Archives "${archives}/";\n`
      )
      assert.ok(existsSync(path.join(archives, 'partial')))
      assert.deepEqual(calls, [
        'npx --no-install playwright install-deps chromium holding 0',
      ])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test('a failed install drops the restored package files, so the retry downloads them all', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
    try {
      const archives = path.join(directory, 'ubuntu-packages')
      mkdirSync(archives)
      writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one')
      writeFileSync(path.join(archives, 'libtwo_2.0_amd64.deb'), 'two')
      writeFileSync(path.join(archives, 'notes.txt'), 'restored')
      const { status, calls, sleeps } = runScript(['--playwright', 'chromium'], {
        statuses: [0, 100, 0],
        env: { APT_INSTALL_ARCHIVES: archives },
        index: indexOf([
          ['libone', '1.0', 'amd64', 'one'],
          ['libtwo', '2.0', 'amd64', 'two'],
        ]),
      })
      assert.equal(status, 0)
      assert.deepEqual(calls, [
        'sudo apt-get -o APT::Update::Error-Mode=any update',
        'apt-cache show libone=1.0 libtwo=2.0',
        'npx --no-install playwright install-deps chromium holding 2',
        'npx --no-install playwright install-deps chromium holding 0',
      ])
      assert.deepEqual(sleeps, ['1'])
      assert.ok(existsSync(path.join(archives, 'notes.txt')))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  // apt reuses a restored file whose name and size match the index without checking its hash
  // (reproduced on Ubuntu 26.04 in the PR 216 review), so the script checks the hash itself.
  test('drops a restored file whose hash, version or archive the current index does not vouch for', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
    try {
      const archives = path.join(directory, 'ubuntu-packages')
      mkdirSync(archives)
      const files = {
        'libone_1.0_amd64.deb': 'one',
        // Same size as the indexed bytes, different content.
        'libthr_3.0_amd64.deb': 'tri',
        // A version the index no longer lists.
        'libold_0.9_amd64.deb': 'old',
        'broken_1.0_amd64.deb': 'not an archive',
        'libany_5.0_all.deb': 'any',
      }
      for (const [name, body] of Object.entries(files))
        writeFileSync(path.join(archives, name), body)
      const { status, calls, stdout } = runScript(['--playwright', 'chromium'], {
        env: { APT_INSTALL_ARCHIVES: archives },
        index: indexOf([
          ['libone', '1.0', 'amd64', 'one'],
          ['libthr', '3.0', 'amd64', 'thr'],
          ['libold', '1.0', 'amd64', 'old'],
          ['libany', '5.0', 'all', 'any'],
        ]),
      })
      assert.equal(status, 0)
      assert.deepEqual(
        readdirSync(archives)
          .filter((name) => name.endsWith('.deb'))
          .sort(),
        ['libany_5.0_all.deb', 'libone_1.0_amd64.deb']
      )
      assert.equal(calls[0], 'sudo apt-get -o APT::Update::Error-Mode=any update')
      assert.equal(
        calls.at(-1),
        'npx --no-install playwright install-deps chromium holding 2'
      )
      assert.match(
        stdout,
        /kept 2, dropped 3 \(0 symlinks, 1 unreadable, 0 under a name apt would not give them, 2 the index does not vouch for\)\./
      )
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  // PR 256 run 44523768936: security.ubuntu.com refused one index refresh, the cache was dropped
  // whole, and the re-download from a slow mirror ran past the step's 600 s bound. A partial
  // refresh leaves apt its signed indexes, which install-deps installs from too, so the check
  // runs against them: a file they vouch for stays, any other goes.
  test('a partial index refresh still checks the restored files against the indexes apt holds', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
    try {
      const archives = path.join(directory, 'ubuntu-packages')
      mkdirSync(archives)
      writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one')
      // Same size as the indexed bytes, different content.
      writeFileSync(path.join(archives, 'libtwo_2.0_amd64.deb'), 'tvo')
      const { status, calls, stdout } = runScript(['--playwright', 'chromium'], {
        statuses: [100, 0],
        env: { APT_INSTALL_ARCHIVES: archives },
        index: indexOf([
          ['libone', '1.0', 'amd64', 'one'],
          ['libtwo', '2.0', 'amd64', 'two'],
        ]),
      })
      assert.equal(status, 0)
      assert.deepEqual(calls, [
        'sudo apt-get -o APT::Update::Error-Mode=any update',
        'apt-cache show libone=1.0 libtwo=2.0',
        'npx --no-install playwright install-deps chromium holding 1',
      ])
      assert.deepEqual(
        readdirSync(archives).filter((name) => name.endsWith('.deb')),
        ['libone_1.0_amd64.deb']
      )
      assert.match(stdout, /::warning::The package index refresh was partial;/)
      assert.match(
        stdout,
        /kept 1, dropped 1 \(0 symlinks, 0 unreadable, 0 under a name apt would not give them, 1 the index does not vouch for\)\./
      )
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  // Codex check of the PR 256 apt fix: apt picks a cached file by the name it builds from the
  // version it installs (package_version_arch.deb, ':' as %3a) and checks only the size, so an
  // authentic older archive the index still vouches for, stored under a newer version's name,
  // would install as that version. A file must sit at its own name, and a symlink, which the
  // regular-file scan would not check, is dropped.
  test("drops a vouched-for archive stored under another version's name, and any symlink", () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
    try {
      const archives = path.join(directory, 'ubuntu-packages')
      mkdirSync(archives)
      // libone 1.0's real bytes, stored where apt looks for libone 2.0.
      writeFileSync(path.join(archives, 'libone_2.0_amd64.deb'), 'one')
      writeFileSync(
        path.join(archives, 'libone_2.0_amd64.deb.control'),
        'Package: libone\nVersion: 1.0\nArchitecture: amd64\n'
      )
      // An epoch version: apt names the file with ':' as %3a.
      writeFileSync(path.join(archives, 'libep_1%3a2.0_amd64.deb'), 'epo')
      writeFileSync(
        path.join(archives, 'libep_1%3a2.0_amd64.deb.control'),
        'Package: libep\nVersion: 1:2.0\nArchitecture: amd64\n'
      )
      writeFileSync(path.join(directory, 'outside.deb'), 'two')
      symlinkSync(
        path.join(directory, 'outside.deb'),
        path.join(archives, 'libtwo_2.0_amd64.deb')
      )
      const { status, calls, stdout } = runScript(['--playwright', 'chromium'], {
        env: { APT_INSTALL_ARCHIVES: archives },
        index: indexOf([
          ['libone', '1.0', 'amd64', 'one'],
          ['libone', '2.0', 'amd64', 'new'],
          ['libep', '1:2.0', 'amd64', 'epo'],
          ['libtwo', '2.0', 'amd64', 'two'],
        ]),
      })
      assert.equal(status, 0)
      assert.deepEqual(
        readdirSync(archives)
          .filter((name) => name.endsWith('.deb'))
          .sort(),
        ['libep_1%3a2.0_amd64.deb']
      )
      assert.equal(
        calls.at(-1),
        'npx --no-install playwright install-deps chromium holding 1'
      )
      assert.match(
        stdout,
        /kept 1, dropped 2 \(1 symlinks, 0 unreadable, 1 under a name apt would not give them, 0 the index does not vouch for\)\./
      )
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test('a partial refresh whose indexes vouch for no restored file leaves nothing to install from', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
    try {
      const archives = path.join(directory, 'ubuntu-packages')
      mkdirSync(archives)
      writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one')
      const { status, calls, stdout } = runScript(['--playwright', 'chromium'], {
        statuses: [100, 0],
        env: { APT_INSTALL_ARCHIVES: archives },
        index: '',
      })
      assert.equal(status, 0)
      assert.deepEqual(calls, [
        'sudo apt-get -o APT::Update::Error-Mode=any update',
        'apt-cache show libone=1.0',
        'npx --no-install playwright install-deps chromium holding 0',
      ])
      assert.match(
        stdout,
        /kept 0, dropped 1 \(0 symlinks, 0 unreadable, 0 under a name apt would not give them, 1 the index does not vouch for\)\./
      )
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  // PR 257 run 44602208565 (burn-in 3): on Ubuntu 26.04 an x86-64-v3 runner installs the
  // amd64v3 builds: Architecture amd64, Architecture-Variant amd64v3, and apt saves them as
  // libsndfile1_1.2.2-4_amd64v3.deb (measured in an ubuntu:26.04 container). The old check built
  // the name from the control field's amd64: every restored WebKit package but the 16
  // architecture-independent ones was dropped, so 111 MB of the 140 MB had to be downloaded
  // again, and the shard timed out at the step's 600 s bound in the middle of that download.
  // apt names the file by the index stanza's Architecture-Variant, else its Architecture
  // (apt 3.2's acquire-item.cc and deblistparser.cc), never by the pool path; so does the check.
  test('names a restored file as apt does: by Architecture-Variant, else Architecture, never the pool path', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
    try {
      const archives = path.join(directory, 'ubuntu-packages')
      mkdirSync(archives)
      const restore = (file, name, bytes) => {
        writeFileSync(path.join(archives, file), bytes)
        writeFileSync(
          path.join(archives, `${file}.control`),
          `Package: ${name}\nVersion: 2.0\nArchitecture: amd64\n`
        )
      }
      restore('libvar_2.0_amd64v3.deb', 'libvar', 'var')
      // A variant build stored under the control field's architecture: apt never looks there.
      restore('libbas_2.0_amd64.deb', 'libbas', 'bas')
      // A stanza with no variant whose pool path happens to end in amd64v3: apt names the file
      // from the stanza's Architecture, amd64.
      restore('libodd_2.0_amd64.deb', 'libodd', 'odd')
      const record = (name, bytes, { variant, pool }) =>
        [
          `Package: ${name}`,
          'Architecture: amd64',
          ...(variant ? [`Architecture-Variant: ${variant}`] : []),
          'Version: 2.0',
          `Filename: pool/main/${name}_2.0_${pool}.deb`,
          `SHA256: ${createHash('sha256').update(bytes).digest('hex')}`,
          '',
        ].join('\n')
      const { status, calls, stdout } = runScript(['--playwright', 'webkit'], {
        env: { APT_INSTALL_ARCHIVES: archives },
        index: [
          record('libvar', 'var', { variant: 'amd64v3', pool: 'amd64v3' }),
          record('libbas', 'bas', { variant: 'amd64v3', pool: 'amd64v3' }),
          record('libodd', 'odd', { pool: 'amd64v3' }),
        ].join('\n'),
      })
      assert.equal(status, 0)
      assert.deepEqual(
        readdirSync(archives)
          .filter((name) => name.endsWith('.deb'))
          .sort(),
        ['libodd_2.0_amd64.deb', 'libvar_2.0_amd64v3.deb']
      )
      assert.equal(
        calls.at(-1),
        'npx --no-install playwright install-deps webkit holding 2'
      )
      assert.match(
        stdout,
        /kept 2, dropped 1 \(0 symlinks, 0 unreadable, 1 under a name apt would not give them, 0 the index does not vouch for\)\./
      )
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  // Codex review 17: a rejected file that cannot be removed must not be counted as dropped, and
  // apt must not read the directory it stayed in.
  describe('when cleanup or checking cannot finish', () => {
    const withArchives = (setup, options) => {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-archives-'))
      try {
        const archives = path.join(directory, 'ubuntu-packages')
        mkdirSync(archives)
        setup(archives)
        const { env, ...scriptOptions } = options
        const result = runScript(['--playwright', 'webkit'], {
          env: { APT_INSTALL_ARCHIVES: archives, ...env },
          ...scriptOptions,
        })
        return {
          ...result,
          left: readdirSync(archives)
            .filter((name) => name.endsWith('.deb'))
            .sort(),
        }
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }
    // rm refuses any path naming "stuck", as a read-only restore would.
    const stuckRm = {
      rm: 'for a in "$@"; do case "$a" in *stuck*) exit 1;; esac; done\nexec /bin/rm "$@"',
    }

    test('a rejected file that stays is counted apart, and apt falls back to its own directory', () => {
      const { status, stdout, config, installConfigs, left } = withArchives(
        (archives) => {
          writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one')
          writeFileSync(path.join(archives, 'stuck_1.0_amd64.deb'), 'old')
          writeFileSync(path.join(archives, 'libtwo_1.0_amd64.deb'), 'bad')
        },
        {
          env: { GITHUB_ACTIONS: 'true' },
          index: indexOf([
            ['libone', '1.0', 'amd64', 'one'],
            ['libtwo', '1.0', 'amd64', 'two'],
          ]),
          extraStubs: stuckRm,
        }
      )
      assert.equal(status, 0)
      assert.deepEqual(left, ['libone_1.0_amd64.deb', 'stuck_1.0_amd64.deb'])
      assert.match(
        stdout,
        /kept 1, dropped 1 \(0 symlinks, 0 unreadable, 0 under a name apt would not give them, 1 the index does not vouch for\)\. 1 rejected files could not be removed\./
      )
      assert.match(
        stdout,
        /::warning::The restored package files in .* could not all be checked and cleaned up\./
      )
      // The last settings apt reads name no archive directory: the restored files are never used.
      assert.doesNotMatch(config, /Dir::Cache::Archives/)
      assert.match(config, /Acquire::Retries "5";/)
      assert.equal(installConfigs.length, 1)
      assert.match(installConfigs[0], /Dir::Etc::sourceparts "\/dev\/null";/)
      assert.doesNotMatch(installConfigs[0], /Dir::Cache::Archives/)
      assert.doesNotMatch(config, /Dir::Etc::source/)
    })

    // Codex review 18: a listing that fails part way looks like an empty restore unless its
    // producer's status is checked; then apt must not be pointed at the directory.
    for (const [what, type] of [
      ['symlinks', 'l'],
      ['package files', 'f'],
    ]) {
      test(`a failed listing of the restored ${what} leaves the restore unused`, () => {
        const { status, stdout, installConfigs, left } = withArchives(
          (archives) => writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one'),
          {
            index: indexOf([['libone', '1.0', 'amd64', 'one']]),
            // find prints nothing and fails for this listing, as on an unreadable directory.
            extraStubs: {
              find: `case " $* " in *" -type ${type} "*) echo "find: Permission denied" >&2; exit 1;; esac\nexec /usr/bin/find "$@"`,
            },
          }
        )
        assert.equal(status, 0)
        assert.deepEqual(left, ['libone_1.0_amd64.deb'])
        assert.match(stdout, /::warning::Could not list the restored package files in /)
        assert.match(stdout, /could not all be checked and cleaned up\./)
        // The one install ran with settings that name no archive directory.
        assert.equal(installConfigs.length, 1)
        assert.doesNotMatch(installConfigs[0], /Dir::Cache::Archives/)
        assert.match(installConfigs[0], /Acquire::Retries "5";/)
      })
    }

    test('a symlink whose name holds a newline counts once', () => {
      const { stdout, left } = withArchives(
        (archives) => {
          writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one')
          symlinkSync(
            path.join(archives, 'libone_1.0_amd64.deb'),
            path.join(archives, 'two\nlines.deb')
          )
        },
        { index: indexOf([['libone', '1.0', 'amd64', 'one']]) }
      )
      assert.deepEqual(left, ['libone_1.0_amd64.deb'])
      assert.match(
        stdout,
        /kept 1, dropped 1 \(1 symlinks, 0 unreadable, 0 under a name apt would not give them, 0 the index does not vouch for\)\./
      )
    })

    test('a package index file that cannot be created leaves the restore unchecked and unused', () => {
      const { status, stdout, config, left } = withArchives(
        (archives) => writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one'),
        {
          index: indexOf([['libone', '1.0', 'amd64', 'one']]),
          extraStubs: { mktemp: 'exit 1' },
        }
      )
      assert.equal(status, 0)
      assert.deepEqual(left, ['libone_1.0_amd64.deb'])
      assert.match(stdout, /::warning::Could not create a working directory/)
      assert.match(stdout, /could not all be checked and cleaned up\./)
      assert.doesNotMatch(config, /Dir::Cache::Archives/)
    })
  })

  test('refuses an archive directory that is relative or has characters apt would misread', () => {
    for (const archives of ['relative/packages', '/tmp/with space', '/tmp/quote"d']) {
      const { status, calls, config } = runScript(['jq'], {
        env: { APT_INSTALL_ARCHIVES: archives },
      })
      assert.equal(status, 2, archives)
      assert.deepEqual(calls, [], archives)
      assert.equal(config, '', archives)
    }
  })

  test('refuses missing arguments and malformed pauses, and stops when apt cannot be configured', () => {
    assert.equal(runScript([]).status, 2)
    assert.equal(runScript(['--playwright']).status, 2)
    assert.equal(runScript(['jq'], { pauses: '1 soon' }).status, 2)
    const unconfigured = runScript(['jq'], { teeStatus: 1 })
    assert.equal(unconfigured.status, 1)
    assert.deepEqual(unconfigured.calls, [])
  })
})

// Story CC-8.15 (AC6): PR checks on 9a12fced8 lost Real-session community E2E to a slow Ubuntu
// mirror on a missed package cache: the install spent its whole 600 s bound and no test ran. The
// script now holds itself to APT_INSTALL_BUDGET_SECONDS: the runner's mirror gets the first half,
// then one attempt runs against a fallback mirror inside the rest, and a failure names the mirrors,
// the bytes fetched and the missed cache key.
describe('apt-install.sh: the budget and the fallback mirror (AC6)', () => {
  const RUNNER_SOURCES = [
    'Types: deb',
    'URIs: http://azure.archive.ubuntu.com/ubuntu/',
    'Suites: resolute resolute-updates resolute-backports',
    'Components: main universe restricted multiverse',
    'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg',
    '',
    'Types: deb',
    'URIs: http://security.ubuntu.com/ubuntu/',
    'Suites: resolute-security',
    'Components: main universe restricted multiverse',
    'Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg',
    '',
  ].join('\n')
  const KEY = 'ubuntu-packages-v1-Linux-X64-ubuntu26.04-playwright1.64.1-webkit-2026-W49'

  /** A scratch directory with the runner's sources file and a package directory. */
  function scratch(t) {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-budget-'))
    t.after(() => rmSync(directory, { recursive: true, force: true }))
    const sources = path.join(directory, 'ubuntu.sources')
    writeFileSync(sources, RUNNER_SOURCES)
    return { sources, archives: path.join(directory, 'ubuntu-packages') }
  }
  /** `-s TERM -k <grace> <seconds> ...` from a recorded bound. */
  const bound = (line) => {
    const [flag, signal, kill, grace, seconds] = line.split(' ')
    assert.deepEqual([flag, signal, kill], ['-s', 'TERM', '-k'], line)
    return { grace: Number(grace), seconds: Number(seconds) }
  }

  test('slow runner mirror: the bound cuts it, the fallback mirror installs inside the budget', (t) => {
    const { sources, archives } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      env: {
        APT_INSTALL_UBUNTU_SOURCES: sources,
        APT_INSTALL_ARCHIVES: archives,
        APT_INSTALL_BUDGET_SECONDS: '300',
        APT_INSTALL_CACHE_KEY: KEY,
      },
      cuts: [{ status: 124, partial: 4096, deb: 1000 }],
    })
    assert.equal(run.status, 0, run.stderr)
    // One cut attempt on the runner mirror, no retry of it, then one fallback attempt that runs.
    // A SIGTERM during dpkg's unpack leaves dpkg interrupted, so the cut is followed by
    // dpkg --configure -a before the fallback (a no-op when nothing was interrupted).
    assert.deepEqual(run.calls, [
      'cut npx --no-install playwright install-deps webkit',
      'sudo dpkg --configure -a',
      'npx --no-install playwright install-deps webkit holding 1',
    ])
    assert.deepEqual(
      run.sleeps,
      [],
      'a mirror cut by the bound is not retried after a pause'
    )
    assert.match(run.stdout, /hit its bound \(150s for this mirror, status 124\)/)
    assert.match(
      run.stdout,
      /Switching from azure\.archive\.ubuntu\.com to the fallback mirror archive\.ubuntu\.com, mirrors\.edge\.kernel\.org for one last attempt/
    )
    // SIGTERM with 5 s grace (a budget of 60 s or more); the two bounds fit the 300 s budget.
    const [primary, repair, fallback] = run.bounds.map(bound)
    assert.match(run.bounds[1], / sudo -n dpkg --configure -a$/)
    assert.ok(
      repair.seconds > primary.seconds && repair.seconds <= 295,
      'inside the final deadline'
    )
    assert.equal(primary.grace, 5)
    assert.ok(
      primary.seconds > 135 && primary.seconds <= 145,
      `primary ${primary.seconds}`
    )
    assert.ok(fallback.seconds > primary.seconds && fallback.seconds <= 295)
    // Each bound is counted from the script's start: the fallback's ends, SIGKILL grace included,
    // by the 300 s budget however long the runner mirror took (here the stubs take no time).
    assert.ok(fallback.seconds + fallback.grace <= 300)
    // The fallback reads a copy of the runner's sources with every mirror swapped for a mirror
    // list (apt tries each listed mirror in turn), and nothing else.
    const list = /^URIs: (mirror\+file:\/\S+\/mirrors\.txt)$/m.exec(run.sourcesSeen)?.[1]
    assert.ok(list, run.sourcesSeen)
    assert.equal(run.sourcesSeen, RUNNER_SOURCES.replace(/^URIs: .*$/gm, `URIs: ${list}`))
    assert.equal(
      run.mirrorsSeen,
      'http://archive.ubuntu.com/ubuntu\nhttp://mirrors.edge.kernel.org/ubuntu\n'
    )
    assert.equal(
      run.installConfigs.length,
      1,
      'only the fallback attempt reached the installer'
    )
    assert.match(run.installConfigs[0], /Dir::Etc::sourceparts "\/dev\/null";/)
    // The finished file a slow download fetched is kept for the fallback (apt checked it).
    assert.ok(existsSync(path.join(archives, 'done_1.0_amd64.deb')))
    // On exit: apt's config is back, the copy is gone.
    assert.doesNotMatch(run.config, /Dir::Etc::source/)
    assert.equal(
      existsSync(run.sourcesPath),
      false,
      'the fallback sources copy is deleted'
    )
  })

  test('slow on both mirrors: stops inside the budget with one error naming mirrors, bytes and key', (t) => {
    const { sources, archives } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      env: {
        APT_INSTALL_UBUNTU_SOURCES: sources,
        APT_INSTALL_ARCHIVES: archives,
        APT_INSTALL_BUDGET_SECONDS: '300',
        APT_INSTALL_CACHE_KEY: KEY,
      },
      cuts: [
        { status: 124, partial: 4096, deb: 1000 },
        'run',
        { status: 137, partial: 8192, deb: 1000 },
      ],
    })
    assert.equal(run.status, 137)
    assert.deepEqual(run.calls, [
      'cut npx --no-install playwright install-deps webkit',
      'sudo dpkg --configure -a',
      'cut npx --no-install playwright install-deps webkit',
    ])
    assert.equal(run.bounds.length, 3)
    const errors = run.stderr.split('\n').filter((line) => line.startsWith('::error::'))
    assert.deepEqual(errors, [
      `::error::Package install failed 2 times; the last exit status was 137. Mirrors: azure.archive.ubuntu.com, then the fallback archive.ubuntu.com, mirrors.edge.kernel.org. Package files held: ${8192 + 1000} bytes in ${archives}, restored files included. Missed cache key: ${KEY}.`,
    ])
    assert.doesNotMatch(run.config, /Dir::Etc::source/)
  })

  test('quick failures retry on the runner mirror, then the fallback downloads every package', (t) => {
    const { sources, archives } = scratch(t)
    mkdirSync(archives)
    const run = runScript(['--playwright', 'webkit'], {
      env: {
        APT_INSTALL_UBUNTU_SOURCES: sources,
        APT_INSTALL_ARCHIVES: archives,
        APT_INSTALL_BUDGET_SECONDS: '300',
      },
      // The pauses are stubbed, so the runner mirror's half of the budget is not spent.
      statuses: [100, 100, 100, 100],
      pauses: '1 2',
    })
    assert.equal(run.status, 100)
    assert.deepEqual(run.sleeps, ['1', '2'])
    assert.equal(run.calls.length, 4, 'three on the runner mirror, one on the fallback')
    assert.ok(
      !run.calls.some((call) => call.includes('dpkg --configure')),
      'a quick failure interrupted no dpkg run, so nothing is repaired'
    )
    assert.match(run.calls[3], /holding 0$/)
    assert.match(
      run.stderr,
      /::error::Package install failed 4 times; the last exit status was 100\. Mirrors: azure\.archive\.ubuntu\.com, then the fallback archive\.ubuntu\.com, mirrors\.edge\.kernel\.org\. Package files held: 0 bytes in .*, restored files included\. Missed cache key: none\./
    )
  })

  test('a pause that no longer fits before the runner mirror deadline skips to the fallback', (t) => {
    const { sources } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      env: { APT_INSTALL_UBUNTU_SOURCES: sources, APT_INSTALL_BUDGET_SECONDS: '60' },
      statuses: [100, 0],
      pauses: '45',
    })
    assert.equal(run.status, 0)
    assert.deepEqual(run.sleeps, [], 'a 45 s pause does not fit the 30 s half')
    assert.match(
      run.stdout,
      /no time is left on azure\.archive\.ubuntu\.com for a pause of 45s/
    )
    assert.equal(run.calls.length, 2)
    assert.match(run.sourcesSeen, /^URIs: mirror\+file:/m)
    assert.match(run.mirrorsSeen, /^http:\/\/archive\.ubuntu\.com\/ubuntu$/m)
  })

  test('the fallback mirror comes from APT_INSTALL_FALLBACK_MIRROR, and a one-line sources file works', (t) => {
    const { sources } = scratch(t)
    writeFileSync(
      sources,
      'deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] http://azure.archive.ubuntu.com/ubuntu/ resolute main\ndeb http://security.ubuntu.com/ubuntu resolute-security main\n'
    )
    const run = runScript(['--playwright', 'webkit'], {
      env: {
        APT_INSTALL_UBUNTU_SOURCES: sources,
        APT_INSTALL_FALLBACK_MIRROR: 'https://mirror.example.test/ubuntu/',
        APT_INSTALL_BUDGET_SECONDS: '300',
      },
      cuts: [{ status: 124 }],
    })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(
      run.sourcesSeen,
      'deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://mirror.example.test/ubuntu resolute main\ndeb https://mirror.example.test/ubuntu resolute-security main\n'
    )
  })

  test('a dpkg repair that fails after the cut only warns, and the fallback still runs', (t) => {
    const { sources } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      // A 10 s budget waits 1 s for dpkg's lock (budget / 10), so one failed repair is the last.
      env: { APT_INSTALL_UBUNTU_SOURCES: sources, APT_INSTALL_BUDGET_SECONDS: '10' },
      cuts: [{ status: 124 }, { status: 124 }],
    })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(run.calls, [
      'cut npx --no-install playwright install-deps webkit',
      'cut sudo -n dpkg --configure -a',
      'npx --no-install playwright install-deps webkit',
    ])
    assert.match(
      run.stdout,
      /::warning::dpkg --configure -a did not finish after the cut attempt/
    )
  })

  test('the smallest budget, 10 s, still runs an attempt', (t) => {
    const { sources } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      env: { APT_INSTALL_UBUNTU_SOURCES: sources, APT_INSTALL_BUDGET_SECONDS: '10' },
    })
    assert.equal(run.status, 0, run.stderr)
    assert.deepEqual(run.calls, ['npx --no-install playwright install-deps webkit'])
    assert.ok(bound(run.bounds[0]).seconds >= 3)
  })

  test('an unreadable sources file: no fallback attempt, and the error says so', () => {
    const run = runScript(['--playwright', 'webkit'], {
      env: { APT_INSTALL_CACHE_KEY: KEY, APT_INSTALL_BUDGET_SECONDS: '300' },
      cuts: [{ status: 124 }],
    })
    assert.equal(run.status, 124)
    assert.equal(run.calls.length, 1)
    assert.match(run.stdout, /::warning::No fallback mirror attempt/)
    assert.match(
      run.stderr,
      /::error::Package install failed 1 times; the last exit status was 124\. Mirrors: .* \(no fallback attempt\)\. .*Missed cache key: ubuntu-packages-v1-/
    )
  })

  test('the grace before SIGKILL is 1 s under a 60 s budget', (t) => {
    const { sources } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      env: { APT_INSTALL_UBUNTU_SOURCES: sources, APT_INSTALL_BUDGET_SECONDS: '20' },
    })
    assert.equal(run.status, 0)
    const [only] = run.bounds.map(bound)
    assert.equal(only.grace, 1)
    assert.ok(
      only.seconds > 0 && only.seconds <= 9,
      `half of 20 s less the grace: ${only.seconds}`
    )
  })

  test('the index refresh before checking restored files is bounded too', (t) => {
    const { sources, archives } = scratch(t)
    mkdirSync(archives)
    writeFileSync(path.join(archives, 'libone_1.0_amd64.deb'), 'one')
    const run = runScript(['--playwright', 'webkit'], {
      env: {
        APT_INSTALL_UBUNTU_SOURCES: sources,
        APT_INSTALL_ARCHIVES: archives,
        APT_INSTALL_BUDGET_SECONDS: '300',
      },
      index: indexOf([['libone', '1.0', 'amd64', 'one']]),
    })
    assert.equal(run.status, 0)
    assert.match(run.bounds[0], / sudo -n apt-get -o APT::Update::Error-Mode=any update$/)
    assert.match(run.bounds[1], / npx --no-install playwright install-deps webkit$/)
  })

  // Implementer follow-up to 8.15-review.md H3: the budget and fallback are opt-in, so pr-checks
  // and share-card-browser-deps keep the old retries; the step that sets a budget gets a dpkg lock
  // wait inside it, a runner sources file that lists mirrors through mirror+file: is named and
  // rewritten, and the bytes apt holds are read through sudo (apt's partial/ is 0700 _apt).
  test('without a budget: the old retries, no bound, no fallback and the old one-line error', (t) => {
    const { sources } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      env: { APT_INSTALL_UBUNTU_SOURCES: sources, APT_INSTALL_CACHE_KEY: KEY },
      statuses: [100, 100, 7],
    })
    assert.equal(run.status, 7)
    assert.deepEqual(run.bounds, [], 'no attempt runs under timeout')
    assert.equal(run.calls.length, 3)
    assert.equal(run.sourcesSeen, '', 'no fallback sources were read')
    assert.doesNotMatch(run.config, /DPkg::Lock::Timeout/)
    assert.deepEqual(
      run.stderr.split('\n').filter((line) => line.startsWith('::error::')),
      ['::error::Package install failed 3 times; the last exit status was 7.']
    )
  })

  test("with a budget, apt waits for dpkg's lock a tenth of it", (t) => {
    const { sources } = scratch(t)
    const run = runScript(['--playwright', 'webkit'], {
      env: { APT_INSTALL_UBUNTU_SOURCES: sources, APT_INSTALL_BUDGET_SECONDS: '300' },
    })
    assert.equal(run.status, 0)
    assert.match(run.installConfigs[0], /^DPkg::Lock::Timeout "30";$/m)
  })

  test('a runner sources file that lists mirrors through mirror+file: is named and rewritten', (t) => {
    const { sources } = scratch(t)
    const listed = path.join(path.dirname(sources), 'apt-mirrors.txt')
    writeFileSync(
      listed,
      '# runner mirrors\nhttp://azure.archive.ubuntu.com/ubuntu/\thttp://archive.ubuntu.com/ubuntu/\n'
    )
    writeFileSync(
      sources,
      RUNNER_SOURCES.replace(/^URIs: http:\/\/azure\S+$/m, `URIs: mirror+file:${listed}`)
    )
    const run = runScript(['--playwright', 'webkit'], {
      env: {
        APT_INSTALL_UBUNTU_SOURCES: sources,
        APT_INSTALL_BUDGET_SECONDS: '300',
        APT_INSTALL_FALLBACK_MIRROR: 'https://mirror.example.test/ubuntu',
      },
      cuts: [{ status: 124 }],
    })
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /attempt 1 on azure\.archive\.ubuntu\.com hit its bound/)
    assert.doesNotMatch(run.sourcesSeen, /mirror\+file:|azure/)
    assert.equal(
      (run.sourcesSeen.match(/^URIs: https:\/\/mirror\.example\.test\/ubuntu$/gm) ?? [])
        .length,
      2
    )
  })

  test('the bytes held are read through sudo, and without it as this user', () => {
    for (const sudoFails of ['', '1']) {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'apt-held-'))
      try {
        const archives = path.join(directory, 'ubuntu-packages')
        const run = runScript(['--playwright', 'webkit'], {
          env: {
            // No readable sources file, so the cut attempt is the last and the error follows it.
            APT_INSTALL_ARCHIVES: archives,
            APT_INSTALL_BUDGET_SECONDS: '300',
            SUDO_FIND_FAILS: sudoFails,
          },
          cuts: [{ status: 124, partial: 4096, deb: 1000 }],
        })
        assert.equal(run.status, 124, run.stderr)
        assert.match(
          run.stderr,
          new RegExp(`Package files held: ${4096 + 1000} bytes in ${archives}`),
          `sudo ${sudoFails ? 'refused' : 'allowed'}`
        )
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }
  })

  test('refuses a budget, fallback mirror or sources path it cannot trust, before any apt call', () => {
    for (const env of [
      { APT_INSTALL_BUDGET_SECONDS: '0' },
      { APT_INSTALL_BUDGET_SECONDS: '1' },
      { APT_INSTALL_BUDGET_SECONDS: '9' },
      { APT_INSTALL_BUDGET_SECONDS: '600' },
      { APT_INSTALL_BUDGET_SECONDS: '5m' },
      { APT_INSTALL_BUDGET_SECONDS: '-3' },
      { APT_INSTALL_FALLBACK_MIRROR: 'ftp://archive.ubuntu.com/ubuntu' },
      { APT_INSTALL_FALLBACK_MIRROR: 'http://archive.ubuntu.com/ubuntu#x' },
      { APT_INSTALL_FALLBACK_MIRROR: 'http://archive.ubuntu.com/$(id)' },
      { APT_INSTALL_FALLBACK_MIRROR: 'http://a.test/ubuntu main' },
      { APT_INSTALL_UBUNTU_SOURCES: 'relative/ubuntu.sources' },
      { APT_INSTALL_UBUNTU_SOURCES: '/etc/apt/with space' },
    ]) {
      const run = runScript(['jq'], { env })
      assert.equal(run.status, 2, JSON.stringify(env))
      assert.deepEqual(run.calls, [], JSON.stringify(env))
      assert.equal(run.config, '', JSON.stringify(env))
    }
  })

  test('the browser setup step passes the budget and the key, under a backstop below 600 s', () => {
    const action = parse(original('.github/actions/setup-playwright-browsers/action.yml'))
    const step = action.runs.steps.find((one) => /apt-install\.sh/.test(one.run ?? ''))
    assert.equal(step.env.APT_INSTALL_BUDGET_SECONDS, '300')
    assert.equal(
      step.env.APT_INSTALL_CACHE_KEY,
      '${{ steps.ubuntu_packages_key.outputs.key }}'
    )
    const backstop =
      /timeout --kill-after=(\d+) (\d+) bash scripts\/ci\/apt-install\.sh/.exec(step.run)
    assert.ok(backstop, step.run)
    const [, kill, seconds] = backstop.map(Number)
    assert.ok(seconds > 300 && seconds + kill < 600, `backstop ${seconds}+${kill}`)
  })
})
