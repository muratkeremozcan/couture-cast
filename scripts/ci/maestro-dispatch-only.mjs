// Owner rule, 2026-12-29: no pull request, push or schedule starts a job that installs or runs
// Maestro. The flows, runners and jobs stay in the repository and start by manual dispatch only,
// while Epic 10 moves the native tests to Mobilewright.
//
// Many jobs never name Maestro in their YAML: they run a .sh or .mjs file that does. So for each
// step this follows the files its text names, the files those name, spawn or import, and the npm
// scripts and local composite actions on the way. A step that reaches Maestro is allowed when the
// workflow starts by dispatch alone, or when its job or the step itself requires a dispatch, also
// inside a composite action. An npm install is followed into the hooks it runs.
//
// Limits: a script path built at run time from variables is not followed, and neither is an npm
// command passed as a list of words (`spawn('npm', ['ci'])`) or the list of unit tests
// scripts/ci/node-test-gate.mjs discovers, which drive no device.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse } from 'yaml'
import { requiresTerm } from './cache-policy.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const DISPATCH = 'workflow_dispatch'
const DISPATCH_TEST =
  /^(?:github\.event_name\s*==\s*'workflow_dispatch'|'workflow_dispatch'\s*==\s*github\.event_name)$/

/**
 * Text that installs the Maestro CLI or launches it: the installer, the CLI's directory, the
 * helpers of scripts/maestro-version.mjs that locate it, a `maestro` subcommand, or a process
 * started with 'maestro' as its program.
 */
const USES_MAESTRO = [
  /maestro-install\.mjs|\bmaestro:install\b|get\.maestro\.mobile\.dev/,
  /\.maestro\/bin/,
  /\b(?:MAESTRO_BIN|resolveMaestroBin)\b/,
  /\bnpx\s+(?:--?[\w-]+\s+)*maestro\b/,
  /(?:^|[\s"'`/;&|(])maestro"?\s+(?:--?[\w-]+\s+(?:"?\$?[\w{}-]+"?\s+)?)*(?:test|check-syntax|hierarchy|studio|record|cloud|start-device)\b/m,
  /\b(?:run|child|spawn\w*|exec\w*)\(\s*['"]maestro['"]/,
  /(?:\?\?|\?|:)\s*['"]maestro['"]/,
]

/** Files that match the text above and start nothing: this rule and the CLI's own locator. */
const NEVER_LAUNCH = new Set([
  'scripts/ci/maestro-dispatch-only.mjs',
  'scripts/maestro-version.mjs',
])

/**
 * Runners with commands that never touch Maestro. The browser lane and the Mobilewright jobs call
 * run-story68-native.mjs for these; any other command of it, or one this cannot read, counts.
 */
export const MAESTRO_FREE_COMMANDS = Object.freeze({
  'scripts/run-story68-native.mjs': Object.freeze([
    'serve',
    'metro',
    'prebuild',
    'build',
    'share-receive-build',
    'a11y-build',
  ]),
})

const SOURCE = /\.(?:mjs|cjs|js|sh|ts)$/
const TOKEN = /[\w@.\-/]+\.(?:mjs|cjs|js|sh|ts)\b/g
const TOP = /(?:^|\/)((?:scripts|apps|packages|mobilewright|playwright|tools)\/.*)$/

const withoutComments = (text) =>
  String(text ?? '')
    .split('\n')
    .filter((line) => !/^\s*(?:#|\/\/|\/?\*(?:[\s*/]|$))/.test(line))
    .join('\n')

/** Every string inside a YAML value. */
function strings(value) {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

/** The files of the repository, read once each. `overlay` adds or replaces files for a test. */
export function repository(directory = root, overlay = {}) {
  const cache = new Map()
  const read = (file) => {
    if (file in overlay) return overlay[file]
    if (!cache.has(file)) {
      const full = path.join(directory, file)
      const found = fs.existsSync(full) && fs.statSync(full).isFile()
      cache.set(file, found ? fs.readFileSync(full, 'utf8') : null)
    }
    return cache.get(file)
  }
  const list = (dir) => {
    const full = path.join(directory, dir)
    return fs.existsSync(full) ? fs.readdirSync(full) : []
  }
  const isDirectory = (dir) =>
    Object.keys(overlay).some((file) => file.startsWith(`${dir}/`)) ||
    (!dir.startsWith('..') &&
      fs.statSync(path.join(directory, dir), { throwIfNoEntry: false })?.isDirectory() ===
        true)
  const scripts = new Map()
  const manifests = [
    'package.json',
    'mobilewright/package.json',
    ...['apps', 'packages'].flatMap((dir) =>
      list(dir).map((name) => `${dir}/${name}/package.json`)
    ),
  ]
  for (const manifest of manifests)
    for (const [name, body] of Object.entries(
      JSON.parse(read(manifest) ?? '{}').scripts ?? {}
    ))
      scripts.set(name, [
        ...(scripts.get(name) ?? []),
        { body, base: path.dirname(manifest) },
      ])
  return { read, isDirectory, scripts, manifests }
}

/** The command words a text passes to `file`, or null when one of its uses cannot be read. */
function commandsFor(text, file) {
  const name = path.basename(file).replace(/[.]/g, '\\.')
  const words = []
  const uses = [...text.matchAll(new RegExp(`${name}(?<after>[^\\n]*)`, 'g'))]
  for (const { index, groups } of uses) {
    const word = /^['"]?\s*,?\s*['"]?([a-z][\w-]*)/.exec(groups.after)?.[1]
    if (word) {
      words.push(word)
      continue
    }
    // `const native = 'scripts/x.mjs'`, then `[native, 'serve', ...]` at every use.
    const line = text.slice(text.lastIndexOf('\n', index) + 1, index)
    const variable = /\bconst (\w+) = ['"][^'"]*$/.exec(line)?.[1]
    if (!variable) return null
    const mentions = [
      ...text.matchAll(new RegExp(`\\b${variable}\\b(?<rest>[^\\n]*)`, 'g')),
    ]
    for (const { index: at, groups: use } of mentions) {
      if (at >= index - line.length && at < index) continue
      const passed = /^\s*,\s*['"]([a-z][\w-]*)['"]/.exec(use.rest)?.[1]
      if (!passed) return null
      words.push(passed)
    }
  }
  return words
}

/** The repository files a text names, to spawn or to import. `base` is the directory it runs in. */
function referencedFiles(text, base, repo) {
  const found = new Set()
  const add = (candidate) => {
    const file = path.normalize(candidate)
    if (SOURCE.test(file) && !file.startsWith('..') && repo.read(file) !== null)
      found.add(file)
  }
  // path.join(root, 'scripts', 'ci', 'x.mjs') names scripts/ci/x.mjs.
  for (const body of [text, text.replace(/['"],\s*['"]/g, '/')])
    for (const [token] of body.matchAll(TOKEN)) {
      const fromTop = TOP.exec(token)?.[1]
      if (fromTop) add(fromTop)
      add(path.join(base, token))
    }
  return [...found].filter((file) => {
    const free = MAESTRO_FREE_COMMANDS[file]
    if (!free) return true
    const commands = commandsFor(text, file)
    return commands === null || commands.some((command) => !free.includes(command))
  })
}

/** The words of each `npm ...` command in a text, without the quotes and braces around them. */
const npmCommands = (text) =>
  [...text.matchAll(/\bnpm\s+([^\n;&|]*)/g)].map(([, rest]) =>
    rest.split(/\s+/).map((word) => word.replace(/^['"]+|['"})]+$/g, ''))
  )
const ignoresScripts = (words) =>
  words.some((word) => /^--ignore-scripts(?:=true)?$/.test(word))

/** npm's names for `install` and `ci`, and the commands whose arguments can be one of them. */
const INSTALLS =
  /^(?:install|i|in|ins|inst|insta|instal|isnt|isnta|isntal|isntall|add|ci|clean-install|ic|install-clean|isntall-clean|install-test|it|install-ci-test|cit|clean-install-test|sit)$/
const OTHER_COMMANDS = /^(?:run|run-script|rum|urn|exec|x|test|tst|t|start|stop|restart)$/
/** The hooks of the installed package, and those of each of its workspaces, as npm 11 runs them. */
const INSTALL_HOOKS = [
  ...['predependencies', 'dependencies', 'postdependencies'],
  ...['preinstall', 'install', 'postinstall'],
  ...['prepublish', 'preprepare', 'prepare', 'postprepare'],
]
const WORKSPACE_HOOKS = ['preinstall', 'install', 'postinstall', 'prepare']

/** The folder of the closest package.json at or above `directory`, where npm installs. */
function packageFolder(directory, repo) {
  for (let folder = path.normalize(directory); ; folder = path.dirname(folder)) {
    if (repo.read(path.join(folder, 'package.json')) !== null) return folder
    if (['.', '/', '..'].includes(folder)) return null
  }
}

/**
 * The hooks the npm installs of a text run, unless `--ignore-scripts` turns them off. `cwd` is the
 * directory the text runs in, where npm finds its package and resolves `--prefix`.
 */
function installHooks(text, cwd, repo) {
  return npmCommands(text).flatMap((words) => {
    const command = words.find((word) => INSTALLS.test(word) || OTHER_COMMANDS.test(word))
    if (!command || !INSTALLS.test(command) || ignoresScripts(words)) return []
    const prefix = /(?:^|\s)(?:--prefix|-C)(?:=|\s+)(\S+)/.exec(words.join(' '))?.[1]
    const folder = prefix
      ? path.normalize(path.join(cwd, prefix))
      : packageFolder(cwd, repo)
    if (folder === null) return []
    const hooksOf = (file, names) => {
      const { scripts = {} } = JSON.parse(repo.read(file) ?? '{}')
      return names
        .filter((name) => scripts[name])
        .map((name) => ({ body: scripts[name], base: path.dirname(file) }))
    }
    const file = path.join(folder, 'package.json')
    const own = hooksOf(file, INSTALL_HOOKS)
    // Only the root package has workspaces.
    if (file !== 'package.json') return own
    const workspaces = repo.manifests.filter((name) => /^(?:apps|packages)\//.test(name))
    return [...own, ...workspaces.flatMap((name) => hooksOf(name, WORKSPACE_HOOKS))]
  })
}

/**
 * The npm scripts a text runs, from every package.json that defines the name. npm also runs the
 * script's pre and post hooks unless `--ignore-scripts` turns them off. Words after `--` are the
 * script's own arguments, except the first one when no script is named before it.
 */
function npmScripts(text, repo) {
  return npmCommands(text).flatMap((all) => {
    const end = all.includes('--') ? all.indexOf('--') : all.length
    const options = all.slice(0, end)
    const named = options.some((word) => repo.scripts.has(word))
    const words = named ? options : [...options, ...all.slice(end + 1, end + 2)]
    const hooks = !ignoresScripts(options)
    return words.flatMap((word) => {
      const own = repo.scripts.get(word) ?? []
      if (!hooks) return own
      const bases = new Set(own.map(({ base }) => base))
      return [`pre${word}`, word, `post${word}`].flatMap((name) =>
        (repo.scripts.get(name) ?? []).filter(({ base }) => bases.has(base))
      )
    })
  })
}

/**
 * Every directory a command of this text could run in: the one the text starts in, and each one a
 * literal `cd` could lead to from there, printed ones included. It reads no shell syntax, so it can
 * report too much and misses none. Directories that do not exist are left out, which also ends the
 * walk of files that name each other.
 */
function directoriesOf(text, start, repo) {
  const found = new Set([start])
  for (const { groups } of text.matchAll(/(?<![\w@./-])cd\s+['"]?(?<to>[\w@./-]+)/g))
    for (const directory of [...found]) {
      const next = path.join(directory, groups.to).replace(/\/$/, '')
      if (repo.isDirectory(next)) found.add(next)
    }
  return [...found]
}

/**
 * The chain of files from a text to Maestro, `[]` when the text itself uses it, or null. `start` is
 * the directory the text runs in. A file a text names is read with two directories: `base` is its
 * own, for the files it names in turn, and `cwd` is still the one of the command that called it.
 */
export function maestroPath(text, start, repo) {
  const seen = new Set()
  const queue = [{ text: withoutComments(text), base: start, cwd: start, chain: [] }]
  /** What a text starts that was not followed yet: npm scripts, install hooks and files. */
  const calledFrom = (body, base, cwd, chain) => {
    const found = []
    for (const script of [...npmScripts(body, repo), ...installHooks(body, cwd, repo)]) {
      const key = `npm:${script.base}:${script.body}`
      if (seen.has(key)) continue
      seen.add(key)
      const { body: text, base: folder } = script
      found.push({ text, base: folder, cwd: folder, chain: [...chain, text] })
    }
    for (const file of referencedFiles(body, base, repo)) {
      const key = `${cwd}:${file}`
      if (seen.has(key) || NEVER_LAUNCH.has(file)) continue
      seen.add(key)
      found.push({
        text: withoutComments(repo.read(file)),
        base: path.dirname(file),
        cwd,
        chain: [...chain, file],
      })
    }
    return found
  }
  while (queue.length > 0) {
    const { text: body, base, cwd, chain } = queue.shift()
    if (USES_MAESTRO.some((pattern) => pattern.test(body))) return chain
    for (const folder of directoriesOf(body, cwd, repo))
      queue.push(...calledFrom(body, base === cwd ? folder : base, folder, chain))
  }
  return null
}

/**
 * How one step reaches Maestro, through its action, its text or a local composite action, and
 * whether a condition inside that action keeps it to a manual dispatch. `directory` is the default a
 * `run` step without its own working directory starts in.
 */
function stepPath(step, repo, directory = '.') {
  const uses = String(step.uses ?? '')
  if (/maestro/i.test(uses.replace(/^\.\/.*/, ''))) return { via: [uses], byHand: false }
  const base = step['working-directory'] ?? (step.run ? directory : '.')
  // The step's name and condition start nothing.
  const text = strings({ ...step, name: '', if: '', uses: '' }).join('\n')
  const own = maestroPath(text, base, repo)
  if (own) return { via: own, byHand: false }
  if (!uses.startsWith('./')) return null
  const action = ['action.yml', 'action.yaml']
    .map((name) => path.join(uses, name))
    .find((file) => repo.read(file) !== null)
  if (!action) return null
  // A composite action's own steps ignore the caller's default directory.
  const found = (parse(repo.read(action))?.runs?.steps ?? []).flatMap((inner) => {
    const nested = stepPath(inner, repo)
    if (!nested) return []
    const byHand = nested.byHand || requiresDispatch(inner.if)
    return [{ via: [action, ...nested.via], byHand }]
  })
  // One step that any event can start decides, whatever its siblings require.
  return found.find(({ byHand }) => !byHand) ?? found[0] ?? null
}

const eventsOf = (workflow) => {
  const on = workflow?.on ?? workflow?.[true]
  if (typeof on === 'string') return [on]
  return Array.isArray(on) ? on : Object.keys(on ?? {})
}
/** The working directory a job or a workflow sets for its `run` steps. */
const defaultDirectory = (holder) => holder?.defaults?.run?.['working-directory']

/** Whether a job's or a step's `if` can hold only on a manual dispatch. */
export const requiresDispatch = (condition) => requiresTerm(condition, DISPATCH_TEST)

/**
 * Every step that installs or runs Maestro, with how it gets there and whether it can start only by
 * manual dispatch. A `workflow_call` counts as an automatic start: its caller decides the event.
 */
export function maestroSteps(workflows, repo) {
  const rows = []
  for (const [file, workflow] of Object.entries(workflows)) {
    const events = eventsOf(workflow)
    const byHand = events.length > 0 && events.every((event) => event === DISPATCH)
    for (const [id, job] of Object.entries(workflow?.jobs ?? {})) {
      const directory = defaultDirectory(job) ?? defaultDirectory(workflow)
      for (const [index, step] of (job.steps ?? []).entries()) {
        const reached = stepPath(step, repo, directory)
        if (!reached) continue
        rows.push({
          job: `${file}:${id}`,
          step: step.name ?? step.uses ?? `step ${index + 1}`,
          via: reached.via,
          dispatchOnly:
            byHand ||
            reached.byHand ||
            requiresDispatch(job.if) ||
            requiresDispatch(step.if),
        })
      }
    }
  }
  return rows
}

/** One line for each Maestro step that a pull request, a push or a schedule could start. */
export const maestroDispatchProblems = (workflows, repo) =>
  maestroSteps(workflows, repo)
    .filter(({ dispatchOnly }) => !dispatchOnly)
    .map(
      ({ job, step, via }) =>
        `${job} "${step}" uses Maestro${via.length ? ` through ${via.join(' > ')}` : ''}, so it needs if: github.event_name == '${DISPATCH}'`
    )

/** Every workflow of the repository by file name. */
export function loadWorkflows(directory = root) {
  const dir = path.join(directory, '.github/workflows')
  return Object.fromEntries(
    fs
      .readdirSync(dir)
      .filter((file) => /\.ya?ml$/.test(file))
      .map((file) => [file, parse(fs.readFileSync(path.join(dir, file), 'utf8'))])
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const problems = maestroDispatchProblems(loadWorkflows(), repository())
  if (problems.length > 0) {
    console.error(problems.join('\n'))
    process.exitCode = 1
  } else console.log('Every Maestro job starts by manual dispatch only.')
}
