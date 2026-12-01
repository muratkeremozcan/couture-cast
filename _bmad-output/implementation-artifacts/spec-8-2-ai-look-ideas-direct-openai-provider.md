---
title: 'Story CC-8.2: AI look ideas on a direct OpenAI provider'
type: feature
ticket: '8-2-ai-look-ideas-direct-openai-provider'
created: '2026-12-01'
status: done
baseline_revision: '88a95ddaf2e6e80b81cf2b155e0c574cc979be58'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran:
  - 'agy-full-review-with-codex-security'
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/epic-8-context.md'
  - '_bmad-output/implementation-artifacts/spec-7-23-ai-written-look-ideas.md'
---

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Problem:** CC-7.23 look ideas dispatch to the Vercel AI Gateway, which has no credential in
this project. The owner approved a direct OpenAI provider on 2026-12-01 and put an
`OPENAI_API_KEY` in the root env files and a GitHub Actions secret.

**Approach:** Replace the Gateway adapter in `look-ideas.provider.ts` with one OpenAI Chat
Completions adapter. The CC-7.23 contract, quota, deadline, validation and kill switches stay
as they are. Production enablement waits for deploys after 2026-12-30 and is out of scope.

## Boundaries & Constraints

**Always:** Every request sets `store: false`. The request carries only enumerated style
choices, coarse weather and catalog ids; no account id, `user`, `safety_identifier` or
`metadata`. The key is read from `process.env.OPENAI_API_KEY` at each call and never logged,
echoed in an error, committed or sent to a client bundle. Live dispatch needs
`LOOK_IDEAS_ENABLED=true` and stays off for `CI`, `NODE_ENV=test`, `TEST_ENV`
local, preview or test, and `VERCEL_ENV=preview`.

**Never:** No CI job or test calls the real API. Legacy `AI_GATEWAY_API_KEY` and
`VERCEL_OIDC_TOKEN` no longer enable dispatch. No Vercel, OpenAI account or billing setting
changes. No photo input (CC-7.24 stays off). No web or native UI change.

## Decisions

1. **Provider.** OpenAI API called directly: `POST https://api.openai.com/v1/chat/completions`
   with `redirect: 'error'`. Chat Completions keeps the CC-7.23 request shape, strict
   `json_schema` output and the existing completion parser.
2. **Model.** Pinned snapshot `gpt-5.4-nano-2026-03-17` (GET `/v1/models/<id>` returned 200 on
   2026-12-01), with `reasoning_effort: 'none'` so the 400-token `max_completion_tokens`
   budget goes to visible output.
3. **Cost per call.** Published rates are $0.20 per million input tokens and $1.25 per million
   output tokens. About 1,000 input and at most 400 output tokens cost about $0.0007 per call.
4. **Timeout and limits (unchanged from CC-7.23).** One five-second deadline shared by budget
   accounting and dispatch; three dispatches per account per UTC day; $0.01 reserved before
   each dispatch against a cumulative $5 cap (500 dispatches). The reservation stays well above
   the measured per-call cost.
5. **Retention change.** CC-7.23 required request-level zero data retention through the
   Gateway. The direct API does not offer that per request: OpenAI keeps abuse monitoring logs
   for up to 30 days, and Zero Data Retention or Modified Abuse Monitoring needs prior OpenAI
   approval for the organization. API data is not used for training by default. Every request
   sets `store: false`, so OpenAI keeps no stored completion for the dashboard or evals. The
   owner accepted this difference on 2026-12-01. Applying for ZDR is an account action outside
   this story.
6. **Owner decision applied (safest choice).** No end-user identifier is sent, even a hashed
   one, so OpenAI receives no account-linked data. Abuse attribution stays in our own quota
   tables.

Links: [OpenAI pricing](https://openai.com/api/pricing/),
[GPT-5.4 nano model page](https://developers.openai.com/api/docs/models/gpt-5.4-nano),
[OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data),
[Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs),
[Chat Completions reference](https://developers.openai.com/api/reference/python/resources/chat/subresources/completions/methods/create).

## I/O & Edge-Case Matrix

| Scenario              | Input / State                                          | Expected Output / Behavior                     | Error Handling                 |
| --------------------- | ------------------------------------------------------ | ---------------------------------------------- | ------------------------------ |
| Enabled dispatch      | Switch on, key set, quota allowed                      | One OpenAI request; validated ranking returned | None                           |
| Kill switch           | CI, test env or preview, key set                       | `enabled` false, no request                    | Rule-based editor              |
| Missing key           | Switch on, key absent or blank, legacy Gateway key set | `enabled` false, no request                    | Rule-based editor              |
| Upstream failure      | 4xx/5xx, body may echo the key                         | Fixed diagnostic thrown, body cancelled        | `provider_error`, null ranking |
| Bad completion        | Truncated, refusal, oversized, unknown ids             | Rejected before ranking                        | `provider_error` or `rejected` |
| Guardian-pending teen | Pending account                                        | No dispatch                                    | Rule-based editor              |

</frozen-after-approval>

## Code Map

- `apps/api/src/modules/personalization/look-ideas.provider.ts`: the only provider. Rename
  `GatewayLookIdeaProvider` to `OpenAILookIdeaProvider`; swap URL, model, token field, add
  `reasoning_effort` and `store`; drop `providerOptions`; `gatewayKey` becomes `openAIKey`
  reading `OPENAI_API_KEY` only. Keep `readCompletion`, `completionSchema`, `SYSTEM_PROMPT`
  and the schema builder.
- `apps/api/src/modules/personalization/personalization.module.ts:29,96`: provider binding.
- `look-ideas.service.ts`, `look-ideas.budget.ts`, controller, contract, utils and clients stay
  unchanged.
- `.env.example`: document `OPENAI_API_KEY` (server-only) and `LOOK_IDEAS_ENABLED`.

## Tasks & Acceptance

**Execution:**

- [x] `apps/api/src/modules/personalization/look-ideas.provider.ts`: OpenAI adapter per
      Decisions 1, 2 and 6.
- [x] `apps/api/src/modules/personalization/personalization.module.ts`: bind the new class.
- [x] `.env.example`: server-only key and switch, with no value.
- [x] Local synthetic smoke from a scratch script with the root `.env.local` key; record only
      outcome, latency and token counts here.
- [x] TEA: tests T1-T12 per the
      [8.2 test plan](../test-artifacts/test-design-8-2-ai-look-ideas-direct-openai-provider.md) (copied into Verification).
- [x] Close the 7.23 Gateway notes with this PR number (#336), sprint-status done, learning path
      Step 105.

**Acceptance Criteria:**

- Given this spec, when reviewed, then Decisions records provider, snapshot, cost, timeout,
  quota, spend cap, links, retention change, owner approval date and `store: false`.
- Given a key and the switch, when dispatch runs, then exactly one request with the top-level
  keys `model`, `max_completion_tokens`, `reasoning_effort`, `store`, `messages` and
  `response_format` reaches the fixed OpenAI URL.
- Given `CI=true` and a key, when provider tests run, then no request leaves the process.
- Given any CC-7.23 acceptance test, when the suite runs, then it passes unchanged.

## Implementation Notes

- Local smoke, 2026-12-01, one synthetic call from a scratch script outside the repo with the
  root `.env.local` key, `NODE_ENV=production` and `LOOK_IDEAS_ENABLED=true`: outcome
  `generated` (HTTP 200, ranking passed validation), latency 2,631 ms, 587 prompt tokens,
  76 completion tokens, 0 reasoning tokens. At published rates that call cost about $0.0002.
- Builder ran `npm ci`, `npm run db:generate` and `npm run build:packages` in the worktree.
  `apps/api` production code typechecks clean.

## Plan Change Log

## Review Triage Log

The reviewer's full review with Codex Security inspected base
`88a95ddaf2e6e80b81cf2b155e0c574cc979be58` and head
`3dac5bef0947a36ef5a09c4959bcea22de4cf118`. Codex Security reported no vulnerabilities. Verdicts: 0 high,
1 medium, 2 low, 0 false. Every finding is fixed in this branch.

| Finding                                     | Verdict | Resolution                                                                                                                                                                                            |
| ------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P2-1 Secret-boundary guard bypasses         | medium  | TEA: guard searches untracked files, pins the single `.github` key use, forbids `LOOK_IDEAS_ENABLED` in workflows and confines the key to the provider in `apps/api/src`, `scripts` and `playwright`. |
| P3-1 7.23 pointer and closeout              | low     | Supersede notes in 7.23 Design Notes and Implementation Notes; sprint status and PR number close before the final push.                                                                               |
| P3-2 Env normalization, empty body, comment | low     | `openAIKey` normalizes `NODE_ENV` and `VERCEL_ENV`; TEA adds casing cases, the empty-body test and the corrected no-egress comment.                                                                   |

## Verification

**Commands:**

- `cd apps/api && npx vitest run src/modules/personalization` -- expected: all pass.
- `npx tsc -p apps/api --noEmit` -- expected: zero errors.
- CC-7.23 regression lanes from the test plan run in CI.

TEA test plan (T1-T12): provider spec rewrite (URL, exact key set, snapshot, rotation, fail
closed, kill switches, real-fetch no-egress proof under `CI=true`, fixed upstream diagnostic,
size cap, refusal and truncation); controller spec extension (secret-free logs and wiring);
one static guard against client-side key reads, committed `sk-` strings and workflows that
enable live dispatch.
