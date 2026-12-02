// Learning path Step 118: GitHub Actions cache budget.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// The one setup-gradle step that writes Gradle's cache, on main only (Story CC-8.15). Every other
// setup-gradle step sets `cache-read-only: true`. scripts/ci/cache-policy.mjs re-exports these as
// part of the policy; they live here, with no dependency, so scripts/ci/prune-actions-cache.mjs
// can read them in the prune workflow, which installs nothing.
export const GRADLE_WRITER = Object.freeze({
  file: '.github/workflows/android-native.yml',
  job: 'android-release-builds',
})
export const GRADLE_WRITER_READ_ONLY = "${{ github.ref != 'refs/heads/main' }}"
