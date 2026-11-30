/**
 * Deployed lanes (Vercel preview and production) run only the tests tagged @deployed-smoke.
 *
 * Every page load and API call a deployed run makes counts against the Vercel Hobby CDN request
 * allowance. One full-suite preview run cost about 20K requests, and November 2026 reached
 * 1,068,791 of the 1,000,000 allowance, which paused deployments until 2026-12-30. The local lane
 * (pr-pw-e2e-local.yml) runs on the same diffs and still runs the whole suite, so product behavior
 * keeps full coverage there. The tagged subset covers what only a real deployment can break:
 * build metadata, web-to-API routing, Supabase auth on the deployed domains, storage uploads,
 * realtime, provider keys (weather, billing, analytics) and the production synthetic member.
 *
 * Tag a test by adding @deployed-smoke to its title or its describe title. Keep the subset small:
 * playwright/support/helpers/deployed-smoke.spec.ts caps the tests each deployed lane lists.
 */
export const DEPLOYED_SMOKE_TAG = '@deployed-smoke'
export const DEPLOYED_SMOKE_GREP = /@deployed-smoke/
