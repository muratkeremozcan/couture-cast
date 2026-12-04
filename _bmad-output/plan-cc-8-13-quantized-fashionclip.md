---
title: 'CC-8.13 quantized FashionCLIP'
type: feature
ticket: ''
created: '2026-12-04'
status: in-review
baseline_revision: '33d9ee04f5b79b64cd174d03bce5c648747dd86b'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/planning-artifacts/epics.md
  - _bmad-output/implementation-artifacts/epic-8-context.md
---

<frozen-after-approval reason="Approved by the instruction to continue export and runtime">

## Intent

Members on a hosted wardrobe worker can opt in to automatic tag suggestions.
Export the pinned FashionCLIP vision graph to INT8 and pair it with FP32 text embeddings
for the production prompt order. Keep manual and existing FP32 behavior.

## Boundaries & Constraints

**Always:** Pin the upstream snapshot, export dependencies, model and ordered prompt cache.
Reuse cached inputs. Record runtime and dependency evidence separately and claim capacity
only for the complete Linux worker under its container limit.

**Never:** Change the Northflank selector, deploy, push, create a PR, or merge. TEA owns
the smoke spec, worker tests it claims and the local acceptance harness.

## I/O & Edge-Case Matrix

| ID  | Scenario      | Input / State                         | Expected Output / Behavior                            | Error Handling                              |
| --- | ------------- | ------------------------------------- | ----------------------------------------------------- | ------------------------------------------- |
| AC1 | Export        | Verified cached FP32 snapshot         | Reproducible INT8 ONNX and matching FP32 prompt cache | Reject mismatches                           |
| AC4 | Hosted opt-in | Engine explicitly set to fashion-clip | Load the bundled INT8 model and consume jobs          | Fail start on invalid model                 |
| AC4 | Hosted manual | Engine explicitly set to manual       | Existing manual tagging flow with no model loaded     | Preserve existing production config refusal |
| AC3 | Legacy FP32   | Existing non-hosted model directory   | Original FP32 inference                               | Keep snapshot verification                  |

</frozen-after-approval>

## Code Map

- `apps/api/model-manifests/fashion-clip-7e3ba62.json` pins the original FP32 snapshot.
- `apps/api/src/modules/wardrobe/fashion-clip-inference.worker.ts` owns prompt evaluation and logit grouping.
- `apps/api/src/workers/wardrobe.bootstrap.ts` selects the engine before processing color-extraction jobs.
- `apps/api/Dockerfile.wardrobe-worker` and `scripts/lib/worker-prune.mjs` assemble the deployed image from a bounded dependency closure.
- `scripts/ci/dependency-audit-exceptions.json` records API tar advisories.
- The prior vision probe in the coordination evidence directory pins the candidate and records standalone measurements.

## Tasks & Acceptance

**Execution:**

- [x] Add an exporter under `scripts/` and a manifest under `apps/api/model-manifests/` that verify inputs, outputs and tool pins.
- [x] Wire a hosted INT8 variant into the existing inference worker and bootstrap, and keep manual startup lazy.
- [x] Bundle only the model artifacts and native dependencies required by the hosted path.
- [x] Establish which dependency paths keep tar in the API audit and report the evidence.
- [ ] Verify with TEA's existing smoke and real hosted worker acceptance harness.

**Acceptance Criteria:**

- AC1. The pinned exporter builds the INT8 ONNX artifact reproducibly.
- AC2. With Docker capped at 512 MB, the whole wardrobe worker stays below 300 MB resident while tagging.
- AC3. The existing tagging smoke passes with FP32 and INT8 results recorded side by side.
- AC4. The hosted image accepts explicit fashion-clip and initializes INT8. Manual behavior remains available.

## Implementation Notes

- Full quantization and cached-vision replay produced the same pinned external ONNX graph and
  weights. The FP32 prompt export reproduced the 48-prompt cache and an occupied output failed
  before a write.
- Hosted INT8 uses external weight mapping, one CPU thread, disabled arena and prepacking,
  and a bounded Sharp affine pass for uploads above 1,024 pixels. The standalone macOS
  4,096-pixel JPEG and alpha PNG peaks were 244,531,200 and 276,938,752 bytes respectively.
- The API production audit retains 18 high or critical tar advisories with the direct
  ONNX Runtime upgrade alone. Pairing Transformers 4.0.0 with ONNX Runtime 1.24.3 in an
  isolated lockfile simulation cleared all 18. The dependency bump is outside this candidate.
- The hosted Linux memory acceptance run remains open.

## Plan Change Log

## Review Triage Log

| Verdict | Finding                                                                                                                               | Disposition                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium  | An exporter output and text graph could name the same fresh path, or an output could be a dangling symlink.                           | The exporter now refuses both before writing.                                                                                                               |
| Medium  | Docker export and complete Linux worker acceptance still need a run.                                                                  | Open in the focused TEA proof.                                                                                                                              |
| Low     | ONNX Runtime ships CUDA installer-only tar in its dependency closure, and the x64 npm package carries duplicate shared-library bytes. | The freeze retains the tested runtime. The hosted path uses CPU only and skips package install scripts. Record the audit and packaging evidence separately. |

## Design Notes

The text tower runs during export. The hosted process can load the signed-off vision graph,
preprocess images, and score them against the fixed text matrix without shipping a tokenizer.
Use bounded local measurements to choose allocation settings and distinguish standalone
memory from complete worker peak RSS.

## Verification

Run the tagging smoke for both variants. Build and start the actual hosted image in both
engine modes. Under a 512 MB cap, submit real queue jobs, read persisted tagging snapshots,
and capture whole-worker peak RSS. Compare fresh export digests and inspect scoped npm
audit output for the exact production dependency paths.
