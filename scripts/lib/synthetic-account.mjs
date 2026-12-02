// Learning path Step 109: Test data hygiene.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
import { randomUUID } from 'node:crypto'

/**
 * Node-side twin of `@couture/testing`'s synthetic-account module (Story CC-8.6).
 *
 * Runner scripts mint throwaway accounts without a built `@couture/testing`
 * dist, so the namespace constant lives here as well. Both copies must stay
 * `synthetic.test`; the census test pins them together. The sweep builds its
 * SQL predicate from this constant.
 */
export const SYNTHETIC_EMAIL_DOMAIN = 'synthetic.test'

const LOCAL_PART_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/

/**
 * `<label><unique>@synthetic.test`. The label is the tier prefix
 * (`mobile-e2e-`, `test-store-`, ...); the unique part defaults to a UUID.
 *
 * @param {string} label
 * @param {string} [unique]
 * @returns {string}
 */
export function syntheticEmail(label, unique = randomUUID()) {
  const localPart = `${label}${unique}`
  if (!label || !LOCAL_PART_PATTERN.test(localPart)) {
    throw new Error(
      `syntheticEmail: label and unique part must be non-empty and use only letters, digits, '.', '_', '+' or '-' (got ${JSON.stringify(localPart)})`
    )
  }

  return `${localPart}@${SYNTHETIC_EMAIL_DOMAIN}`
}
