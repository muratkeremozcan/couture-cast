// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC2 (spec-6-15 D4 `expo-media-library` save and `expo-file-system` rows; T4 and T5
// in backlog-coord/6.15c-test-plan.md): on SDK 56 the root module of expo-media-library and of
// expo-file-system is the new API. The old function names are still exported from the root, as
// stubs that type-check and throw when called (each package's build/legacyWarnings). A call
// through the root import therefore compiles, passes every spec that mocks the module, and fails
// only on a device: Android Save broke this way when the SDK moved. The names are read from the
// installed packages, so the next SDK's list is checked without editing this file.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { MOBILE, sourceFiles } from './no-react-navigation.mjs'

export const PACKAGES = ['expo-media-library', 'expo-file-system']

/** The throwing root stubs a package declares in build/legacyWarnings.d.ts. */
export function removedRootNames(declarations) {
  return [...declarations.matchAll(/export declare function (\w+)\s*\(/g)].map(
    (m) => m[1]
  )
}

export function installedRemovedNames(base = MOBILE) {
  const require = createRequire(path.resolve(base, 'package.json'))
  return Object.fromEntries(
    PACKAGES.map((name) => {
      const root = path.dirname(require.resolve(`${name}/package.json`))
      const file = path.join(root, 'build/legacyWarnings.d.ts')
      return [
        name,
        fs.existsSync(file) ? removedRootNames(fs.readFileSync(file, 'utf8')) : [],
      ]
    })
  )
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')

/**
 * The identifiers a file binds to the package root itself: `import * as X`, a default import,
 * `const X = await import(...)` and `const X = require(...)`. Subpaths such as `/legacy` never
 * match, since the specifier must be the bare package name.
 */
export function rootReceivers(text, name) {
  const specifier = `['"]${escape(name)}['"]`
  const patterns = [
    new RegExp(`import\\s+\\*\\s+as\\s+([\\w$]+)\\s+from\\s*${specifier}`, 'g'),
    new RegExp(
      `import\\s+([\\w$]+)\\s*(?:,\\s*\\{[^}]*\\}\\s*)?from\\s*${specifier}`,
      'g'
    ),
    new RegExp(
      `(?:const|let|var)\\s+([\\w$]+)\\s*=\\s*(?:await\\s+)?(?:import|require)\\s*\\(\\s*${specifier}`,
      'g'
    ),
  ]
  return [
    ...new Set(
      patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((m) => m[1]))
    ),
  ]
}

/**
 * Every call of a removed root stub in a file that imports the package root.
 *
 * @param {Record<string, string>} files path to text
 * @param {Record<string, string[]>} removed package to its throwing root names
 */
export function removedRootProblems(files, removed) {
  const problems = []
  for (const [file, text] of Object.entries(files))
    for (const [name, stubs] of Object.entries(removed)) {
      const root = new RegExp(
        `(?:from\\s*|import\\s*\\(\\s*|require\\s*\\(\\s*)['"]${escape(name)}['"]`
      )
      if (!root.test(text) || stubs.length === 0) continue
      const named = new RegExp(
        `import\\s*\\{([^}]*)\\}\\s*from\\s*['"]${escape(name)}['"]`,
        'g'
      )
      for (const [, list] of text.matchAll(named))
        for (const item of list
          .split(',')
          .map((part) => part.trim().split(/\s+as\s+/)[0]))
          if (stubs.includes(item))
            problems.push(
              `${file}: imports ${item} from the ${name} root, a stub that throws on SDK 56`
            )
      // Destructured from the root (review L2): `const { saveToLibraryAsync } = await
      // import('expo-media-library')` and the `require` form bind the stub without a `.` call.
      const destructured = new RegExp(
        `\\{([^{}]*)\\}\\s*=\\s*(?:await\\s+)?(?:import|require)\\s*\\(\\s*['"]${escape(name)}['"]`,
        'g'
      )
      for (const [, list] of text.matchAll(destructured))
        for (const item of list.split(',').map((part) => part.trim().split(/\s*:\s*/)[0]))
          if (stubs.includes(item))
            problems.push(
              `${file}: destructures ${item} from the ${name} root, a stub that throws on SDK 56`
            )
      // CodeRabbit (PR 350): a call counts only on a receiver bound to the package root, so
      // `Legacy.saveToLibraryAsync` through `expo-media-library/legacy` stays valid beside a root
      // import, and the whole source is scanned, so a call split across lines is still found.
      const receivers = rootReceivers(text, name)
      if (receivers.length === 0) continue
      const call = new RegExp(
        `\\b(${receivers.map(escape).join('|')})\\s*\\??\\.\\s*(${stubs.map(escape).join('|')})\\s*\\(`,
        'g'
      )
      for (const match of text.matchAll(call)) {
        const line = text.slice(0, match.index).split('\n').length
        const source = text.split('\n')[line - 1].trim()
        problems.push(
          `${file}:${line}: calls ${match[2]} on a ${name} root import (${match[1]}): ${source}`
        )
      }
    }
  return problems
}

export function readMobileSources(base = MOBILE) {
  return Object.fromEntries(
    sourceFiles(base).map((file) => [file, fs.readFileSync(file, 'utf8')])
  )
}

function promiseAggregate(array) {
  if (!ts.isArrayLiteralExpression(array)) return
  const call = array.parent
  if (!call || !ts.isCallExpression(call) || call.arguments[0] !== array) return
  const method = call.expression
  if (
    ts.isPropertyAccessExpression(method) &&
    ts.isIdentifier(method.expression) &&
    method.expression.text === 'Promise' &&
    ['all', 'allSettled'].includes(method.name.text)
  )
    return call
}

function promiseForwardingCall(member, receiver) {
  if (ts.isArrayLiteralExpression(member)) return promiseAggregate(member)
  if (
    ts.isPropertyAccessExpression(member) &&
    member.expression === receiver &&
    ['then', 'catch', 'finally'].includes(member.name.text)
  ) {
    const call = member.parent
    if (call && ts.isCallExpression(call) && call.expression === member) return call
  }
}

function relocationIsObserved(call) {
  let value = call
  for (let parent = value.parent; parent; parent = value.parent) {
    if (
      ts.isAwaitExpression(parent) ||
      ts.isReturnStatement(parent) ||
      (ts.isArrowFunction(parent) && parent.body === value)
    )
      return true
    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      (ts.isConditionalExpression(parent) && parent.condition !== value) ||
      (ts.isBinaryExpression(parent) &&
        parent.right === value &&
        [
          ts.SyntaxKind.CommaToken,
          ts.SyntaxKind.AmpersandAmpersandToken,
          ts.SyntaxKind.BarBarToken,
          ts.SyntaxKind.QuestionQuestionToken,
        ].includes(parent.operatorToken.kind))
    ) {
      value = parent
      continue
    }
    const forwarded = promiseForwardingCall(parent, value)
    if (forwarded) {
      value = forwarded
      continue
    }
    break
  }
  return false
}

/**
 * Story 6.15c T5 (spec-6-15 D4 `expo-file-system` row): on SDK 56 `File` and `Directory` `copy`
 * and `move` return promises (expo-file-system src/internal/NativeFileSystem.types.ts). A call
 * that is neither awaited nor returned lets share or save read a file that is not there yet. The
 * app calls neither today; this keeps any new call in a file that imports the root awaited.
 *
 * @param {Record<string, string>} files path to text
 */
export function floatingRelocationProblems(files) {
  const problems = []
  const root = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]expo-file-system['"]/
  for (const [file, text] of Object.entries(files)) {
    if (!root.test(text)) continue
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const lines = text.split('\n')
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name
        if (['copy', 'move'].includes(method.text) && !relocationIsObserved(node)) {
          const { line } = source.getLineAndCharacterOfPosition(method.getStart(source))
          problems.push(
            `${file}:${line + 1}: ${method.text}() is not awaited or returned: ${lines[line].trim()}`
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return problems
}
