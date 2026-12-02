// Learning path Step 109: Test data hygiene.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-109-test-data-hygiene
import { randomUUID } from 'node:crypto'

/**
 * The one email domain every throwaway test account uses (Story CC-8.6).
 *
 * `.test` is reserved by RFC 2606, so no real inbox can receive mail here. The
 * repository sweep (`npm run db:sweep-synthetic`) deletes local accounts in this
 * domain together with the rows and storage objects they own. Seed accounts and
 * the hosted synthetic member stay on `@example.com` and are never swept.
 *
 * `scripts/lib/synthetic-account.mjs` carries the same constant for the Node
 * runner scripts, which cannot import this package without a built dist.
 */
export const SYNTHETIC_EMAIL_DOMAIN = 'synthetic.test'

const LABEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/

/**
 * Builds `<label><unique>@synthetic.test`. The label is the sub-tier marker
 * (`fx-`, `community-e2e-`, `k6-`, ...) so a row still says which tier made it;
 * the unique part defaults to a random UUID so two calls never collide.
 */
export function syntheticEmail(label: string, unique: string = randomUUID()): string {
  const localPart = `${label}${unique}`
  if (!label || !LABEL_PATTERN.test(localPart)) {
    throw new Error(
      `syntheticEmail: label and unique part must be non-empty and use only letters, digits, '.', '_', '+' or '-' (got ${JSON.stringify(localPart)})`
    )
  }

  return `${localPart}@${SYNTHETIC_EMAIL_DOMAIN}`
}

/**
 * True only when the text after the single `@` is exactly `synthetic.test`,
 * compared case-insensitively. Subdomains (`a@sub.synthetic.test`), look-alikes
 * (`a@synthetic.test.example.com`, `a@notsynthetic.test`) and addresses with a
 * second `@` are not in the namespace. The sweep's SQL predicate mirrors this.
 */
export function isSyntheticEmail(email: string | null | undefined): boolean {
  if (typeof email !== 'string') {
    return false
  }

  const [localPart, domain, ...rest] = email.split('@')
  if (!localPart || domain === undefined || rest.length > 0) {
    return false
  }

  return domain.toLowerCase() === SYNTHETIC_EMAIL_DOMAIN
}
