// Learning path Step 126: Keep story status and worker setup in sync.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-126-keep-story-status-and-worker-setup-in-sync
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'

const artifacts = new URL('../../_bmad-output/implementation-artifacts/', import.meta.url)
const storyNumber = /^(?:spec-)?(\d+-\d+[a-z]?)-/
const { development_status: tracker } = parse(
  readFileSync(new URL('sprint-status.yaml', artifacts), 'utf8')
)

const trackerByNumber = new Map()
for (const [key, status] of Object.entries(tracker)) {
  const number = storyNumber.exec(key)?.[1]
  if (!number) continue
  assert.ok(
    !trackerByNumber.has(number),
    `Duplicate sprint tracker story number: ${number}`
  )
  trackerByNumber.set(number, { key, status })
}

test('numbered story and spec status fields agree with sprint-status.yaml', () => {
  const mismatches = []
  let checked = 0
  for (const file of readdirSync(artifacts).sort()) {
    const number = storyNumber.exec(file)?.[1]
    if (!number || !file.endsWith('.md')) continue

    const markdown = readFileSync(new URL(file, artifacts), 'utf8').replace(/\r\n/g, '\n')
    const frontmatter = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(markdown)
    const metadata = frontmatter ? parse(frontmatter[1]) : {}
    const body = markdown.slice(frontmatter?.[0].length ?? 0)
    // Legacy stories put Status above the first section. Later sections can record
    // individual task or verification statuses.
    const header = body.split(/^#{2,6}\s/m, 1)[0]
    const fields = [...header.matchAll(/^Status:[ \t]*(.*)$/gm)].map((match) => [
      'header',
      match[1].trim(),
    ])
    if (metadata && Object.hasOwn(metadata, 'status')) {
      fields.push(['frontmatter', metadata.status])
    }

    const expected = trackerByNumber.get(number)
    for (const [field, status] of fields) {
      checked++
      // BMAD routes frontmatter "in-review". The tracker calls that stage "review".
      const expectedStatus =
        field === 'frontmatter' && expected?.status === 'review'
          ? 'in-review'
          : expected?.status
      if (!expected || status !== expectedStatus) {
        mismatches.push(
          `${file} ${field}: ${String(status)}; expected ${expected ? `${expectedStatus} (${expected.key})` : `a tracker entry for ${number}`}`
        )
      }
    }
  }
  assert.ok(checked > 0, 'No numbered story or spec status fields were checked')
  assert.equal(mismatches.length, 0, mismatches.join('\n'))
})
