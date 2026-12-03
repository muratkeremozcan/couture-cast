#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c follow-up: Hermes on Expo SDK 56 miscompiles an object literal that awaits in any
// property but the last when the literal is a ternary branch. `c ? x : { a: await y(), b: 1 }`
// evaluates to 1, the last property's value, so the face cover's
// `native ? ... : { png: await renderWithPngJs(...), metrics: undefined }` read undefined and
// Expo Go showed "The covered preview couldn't load" (PR 351 Mobile e2e run 47020257403, shard 4).
// Measured in Expo Go 56.0.4 on Android: an await in the last property, in an array, in a call
// argument, or in an object outside a ternary was correct; every non-last await was not.
//
// This guard fails on any object literal that awaits outside its last property when it sits
// inside a ternary branch in code the app ships: apps/mobile and the workspace packages it
// imports, specs excluded. Build the object after the await, or use if/else.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { readShippedSources } from './fetch-class-checks.mjs'

const SPEC = /\.(test|spec)\.[cm]?[jt]sx?$|\/(testing|test-utils|__tests__)\//

const crossesFunction = (node) => ts.isFunctionLike(node) || ts.isClassLike(node)

function awaits(node) {
  let found = false
  const visit = (child) => {
    if (found || crossesFunction(child)) return
    if (ts.isAwaitExpression(child)) found = true
    else ts.forEachChild(child, visit)
  }
  visit(node)
  return found
}

// Object literals inside one ternary branch, without crossing into a nested function, whose
// await sits in a property other than the last.
function miscompiledObjects(branch) {
  const objects = []
  const visit = (node) => {
    if (crossesFunction(node)) return
    if (ts.isObjectLiteralExpression(node)) {
      const properties = node.properties
      if (properties.slice(0, -1).some(awaits)) objects.push(node)
    }
    ts.forEachChild(node, visit)
  }
  visit(branch)
  return objects
}

/**
 * Every object literal Hermes on SDK 56 would evaluate to its last property.
 *
 * @param {Record<string, string>} files path to text
 */
export function hermesAwaitObjectProblems(files) {
  const problems = []
  for (const [file, text] of Object.entries(files)) {
    if (SPEC.test(file)) continue
    const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind)
    const seen = new Set()
    const visit = (node) => {
      if (ts.isConditionalExpression(node)) {
        for (const object of [
          ...miscompiledObjects(node.whenTrue),
          ...miscompiledObjects(node.whenFalse),
        ]) {
          if (seen.has(object.pos)) continue
          seen.add(object.pos)
          const line =
            source.getLineAndCharacterOfPosition(object.getStart(source)).line + 1
          problems.push(
            `${file}:${line}: an object literal in a ternary branch awaits before its last property, which Hermes on SDK 56 evaluates to that last property: ${object
              .getText(source)
              .replace(/\s+/g, ' ')
              .slice(0, 120)}`
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return problems
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const problems = hermesAwaitObjectProblems(readShippedSources())
  if (problems.length) {
    console.error(problems.join('\n'))
    process.exitCode = 1
  } else
    console.log(
      'No ternary branch builds an object around an await in shipped mobile code.'
    )
}
