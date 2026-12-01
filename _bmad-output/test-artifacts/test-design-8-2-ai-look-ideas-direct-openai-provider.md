# Test design for CC-8.2 AI look ideas on a direct OpenAI provider

Risk: high-impact, low-probability. The new code sends member style input and a paid credential to a
third party. Top risks: key leak (logs, errors, fixtures, bundles), live dispatch in CI or preview,
retention control missing (`store` absent), contract drift from CC-7.23, and an extra field that
carries an account id to OpenAI. Tests are API unit level plus a static guard; no new E2E is needed
because the HTTP contract and UI do not change.

## Ownership

TEA owns every test file below. Builder owns production code (provider, module wiring, env docs,
spec, smoke). Builder exports `OpenAILookIdeaProvider`, `LOOK_IDEA_PROVIDER`, `LOOK_IDEA_MODEL`
(`gpt-5.4-nano-2026-03-17`) and the `LookIdeaProviderInput` type from `look-ideas.provider.ts`, and
keeps `generate(input, signal)` and `enabled`. The request keys are exactly `model`,
`max_completion_tokens` (400), `reasoning_effort` (`none`), `store` (`false`), `messages` and
`response_format`.

## New or rewritten tests

`apps/api/src/modules/personalization/look-ideas.provider.spec.ts` (rewrite, Step 105 header):

| ID  | AC   | P   | Test                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ---- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | 2, 1 | P0  | One POST to the fixed OpenAI URL, `redirect: 'error'`, caller signal passed through, Bearer key, pinned `LOOK_IDEA_MODEL`, `store: false`, bounded output tokens, strict `json_schema` with lookId enum and description enum. The top-level request key set is asserted exactly, so no `user`, `metadata`, `safety_identifier` or Gateway `providerOptions` can ride along. The user message is exactly `JSON.stringify(input)` with only weather, profile and candidates. |
| T2  | 1    | P0  | `LOOK_IDEA_MODEL` is a dated snapshot (ends in `-YYYY-MM-DD`), never a floating alias.                                                                                                                                                                                                                                                                                                                                                                                     |
| T3  | 3    | P0  | Key read at use time: the same instance follows a rotated `OPENAI_API_KEY`.                                                                                                                                                                                                                                                                                                                                                                                                |
| T4  | 3    | P0  | Fail closed: key missing, blank or whitespace, and legacy `AI_GATEWAY_API_KEY` or `VERCEL_OIDC_TOKEN` alone: `enabled` false, `generate` null, zero fetch.                                                                                                                                                                                                                                                                                                                 |
| T5  | 3    | P0  | Kill switch matrix with a key present: `CI=true`, `NODE_ENV=test` (also padded or mixed case), `TEST_ENV` local/preview/test, `VERCEL_ENV=preview` (also padded or mixed case), `LOOK_IDEAS_ENABLED` unset/false/TRUE. All zero fetch.                                                                                                                                                                                                                                     |
| T6  | 4    | P0  | `CI=true` with a key and the REAL global fetch left in place: spies on `fetch` and `net.Socket.prototype.connect` (which TLS connections also pass through) record zero calls; generate resolves null. A positive control first proves both spies see a real loopback request. This is the "no request leaves the process" proof.                                                                                                                                          |
| T7  | 3    | P0  | Upstream 401 whose body echoes the key: thrown message is the fixed diagnostic, contains neither key nor body, body cancelled. A thrown error carrying the key is covered at the service boundary by T10.                                                                                                                                                                                                                                                                  |
| T8  | 2    | P0  | 32 KiB cap by declared length and by streamed bytes (kept from CC-7.23).                                                                                                                                                                                                                                                                                                                                                                                                   |
| T9  | 2    | P1  | `finish_reason: 'length'` (even with parseable content), a structured-output refusal (`content: null`, `refusal` set), a `tool_calls` finish and an empty 200 body all reject before ranking parse.                                                                                                                                                                                                                                                                        |

`apps/api/src/modules/personalization/look-ideas.controller.spec.ts` (extend):

| ID  | AC  | P   | Test                                                                                                                                                                  |
| --- | --- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T10 | 3   | P0  | Provider throws an error whose message holds a key-shaped secret: no logger call, response body or status text contains it; outcome telemetry stays `provider_error`. |
| T11 | 2   | P0  | Wiring: the Nest module resolves `LOOK_IDEA_PROVIDER` to the OpenAI provider class (no Gateway class remains).                                                        |

Static guard in `apps/api/src/modules/personalization/look-ideas.secret-boundary.spec.ts`:

| ID  | AC  | P   | Test                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | --- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T12 | 3   | P0  | Whole-repo allowlist (tracked and untracked, planning docs excluded): `OPENAI_API_KEY` appears only in the provider, its two specs, `.env.example`, the TEA review workflow input, one community text fixture and `supabase/config.toml`. No `NEXT_PUBLIC_*OPENAI` or `EXPO_PUBLIC_*OPENAI` anywhere, no key-shaped `sk-` string, no `LOOK_IDEAS_ENABLED` in any workflow, and the only `.github` line naming the key is the review action input. |

## Regression (AC 2, 6: every CC-7.23 test passes unchanged)

- apps/api: `look-ideas.controller.spec.ts` (guardian-pending teen, budget before dispatch, deadline,
  unknown and duplicate ids, p95 lane), `integration/look-ideas-budget.integration.spec.ts` on pg17.
- packages: `api-client/testing/look-ideas-client.spec.ts`, `http-openapi.spec.ts`,
  `utils/src/sample-wardrobe/member-lookbook-ranking.spec.ts`.
- apps/web: `member-lookbook.test.tsx`, `looks/page.test.tsx`. apps/mobile:
  `member-lookbook-ai.test.tsx`, `looks-screen.test.tsx`.
- Playwright `member-lookbook-ai.spec.ts` @local-lane runs in CI (isolated DB only if run locally).

## Spec review checks (AC 1, 5)

- Provider decision records model snapshot, cost per call, timeout, per-account quota, spend cap,
  pricing and data-control links, the retention change against CC-7.23 ZDR, owner approval
  2026-12-01, and `store: false`.
- Smoke record holds only outcome, latency and token counts: no prompt, output text, request id
  or key fragment.
