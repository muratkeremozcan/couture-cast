# k6 Performance Testing

Performance baseline scenarios and load profiles for Couture Cast APIs.

## Directory Structure

- `tests/`: k6 test scripts (bundled with esbuild).
- `helpers/`: Shared k6 helpers (API wrappers, configuration).
- `scripts/`: Environment and test runner scripts.
- `configs/`: (Internal) default k6 configurations.

## Usage

### Local Smoke Tests

Runs 1 VU / 1 iteration across all scenarios to verify API health and basic functionality.

```bash
npm run test:k6          # Alias for test:k6:local
npm run test:k6:local
```

### Local Load Tests

To run with a specific load profile, set the `TEST_CONFIG` environment variable to one of the templates in `packages/k6-utils/templates/load-profiles/`.

Available profiles: `constant-rate`, `ramp-up`, `soak`, `spike`.

```bash
# Run with a constant arrival rate
TEST_CONFIG=packages/k6-utils/templates/load-profiles/constant-rate.json npm run test:k6:local

# Run with a soak test profile
TEST_CONFIG=packages/k6-utils/templates/load-profiles/soak.json npm run test:k6:local
```

### Remote Smoke Tests

```bash
npm run test:k6:preview  # Target Vercel Preview
npm run test:k6:prod     # Target Production
```

### Manual Load Testing (GitHub Actions)

Load tests can be triggered manually via the **k6 load** workflow in GitHub Actions. Supported profiles:

- `smoke` (1 VU, 1 iter)
- `constant-rate`
- `ramp-up`
- `soak`
- `spike`

### Verified signup (Story 8.1)

The signup scenarios create members the only way the API allows: a verified Supabase session,
then `POST /api/v1/auth/signup/federated` with the birthdate (`k6/helpers/api.ts`). k6 mints
the session over the Supabase Auth REST API, so every run needs `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_ANON_KEY` for the project the target API verifies
against. Local and CI smoke runs get them from `.env.local` or the local Supabase start;
`test:k6:preview` and `test:k6:prod` read them from `.env.preview` and `.env.prod`.

- The `auth/signup-finish` threshold times the finish POST alone. The three minting requests
  are tagged `supabase/*` with `phase:identity-mint` and stay out of it.
- Auth caps token verifications per client IP (30 per 5 minutes in `supabase/config.toml`).
  Arrival-rate profiles verify once per signup iteration and need that limit raised on the
  target project; the run fails with a 429 message naming the limit otherwise.
- Every signup leaves a Supabase Auth user and an app account behind on the target.

## Implementation Details

- **Utility Package**: Core logic (JWT, AES, summary handling) is encapsulated in
  `packages/k6-utils`.
- **Bundling**: Tests are written in TypeScript and bundled via `esbuild` before execution.
- **Thresholds**: Each scenario has defined SLOs for latency (p95) and error rate.
- **Infra Delay**: The runner automatically calculates a network baseline before evaluating
  thresholds.
