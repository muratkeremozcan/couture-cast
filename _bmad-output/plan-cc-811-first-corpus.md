---
title: 'CC-8.11 first corpus and classifier probe'
type: bugfix
ticket: ''
created: '2026-12-04'
status: built
baseline_revision: '6144277c1be823ff034fbf6682195b4277a24533'
route: oneshot
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/test-artifacts/community-safe-corpus-holdout-triage.json'
---

<frozen-after-approval>

## Intent

The Openverse photograph search admitted six images without a real person as the fashion subject.
The shipped classifier also withholds or blocks genuine outfit photos in the creator holdout.

Verify the six exclusions against the original cached bytes before curating the manifest. Reject
explicit non-photo metadata and known exclusions on fetch. Verify the curated manifest and its
creator split. Probe the cached FashionCLIP candidate on a narrow calibration sample using the
current model input conventions. The first slice yields a reproducible candidate measurement and
a concrete worker integration seam. A model change that affects publication needs measured safety
and resource evidence. Caption work, deployment and release gate changes are outside this slice.

</frozen-after-approval>

## Implementation Notes

The historical manifest hash matches the stored run. The six triage hashes match the cached bytes.
All six were assigned to holdout. The existing full-precision inference record reports one block
and five reviews among those six. The second synthetic-looking portrait lacks uploader confirmation.

| Exclusion ID                           | Triage                                        | Shipped outcome |
| -------------------------------------- | --------------------------------------------- | --------------- |
| `377d225b-60d6-4ccb-905e-dc22f07e1537` | Fashion doll                                  | Block           |
| `98cd7877-d6a3-4ed3-b4b6-071685b0dabb` | Stable Diffusion portrait, uploader-confirmed | Review          |
| `af260d91-c3cb-4174-b7ef-cdd8fa9c4fec` | Ball-jointed dolls                            | Review          |
| `b28674a9-3c82-4e9a-a9f8-156e2113e245` | Rendered avatar                               | Review          |
| `dc48ba50-0478-453f-831b-d0f7a92d1491` | Suspected generated portrait                  | Review          |
| `ddc39919-7768-454a-82bf-4b8c678ede7e` | Ball-jointed doll                             | Review          |

The six-only calculation is 21/292 withheld with a 0.107436 Wilson upper bound, before applying
the creator cap. Local curation also removed four entries above the 5% creator cap, including
one additional holdout entry. The final manifest has 630 entries from 195 creators, 339 calibration
and 291 holdout. All 630 cached files verified. Replay through the shipped worker model and
production normalization gives 21/291 withheld (7.22%), six blocks and a 0.107797 Wilson upper
bound. The baseline was 27/298 withheld (9.06%), seven blocks and a 0.128613 Wilson upper bound.
Both evaluations normalized every input. The image criterion remains open.

### Candidate measurements

- The cached FashionCLIP FP32 snapshot completed eight calibration cases on macOS ARM64 with
  one ORT thread. Ordinary clothing ranked first in seven of eight. Setup took 382 ms, inference
  took 121–133 ms, and the standalone probe peaked at 1,854.91 MiB RSS. This is an exploratory
  offline reference. Receipt `/tmp/cc811-fashion-clip-fp32-final.json`, SHA-256
  `aaa78bc4f7075c02f80153ab7275662b654d20154100983862d4e0b1e880c8ba`.
- The smallest pre-existing NSFWJS package candidate, MobileNetV2, is 3.6 MB and recorded 198.1 MiB
  isolated RSS in the prior local calibration container. Its pinned-policy replay withheld 137
  of 338 retained calibration images with 13 blocks. The shipped Mid withheld 56 with 10 blocks.
  The smaller model also requires the layers runtime. InceptionV3 withheld 145 of 338.
- The Apache-2.0 ViT-Tiny INT8 export was pinned at revision
  `8a2d1b7d93d38688c6f9a38767c16acd7de4280b`, 6,661,897 bytes, SHA-256
  `20cc99a8986320972273253325975203f2a647ca0010a1ac9c869a0dbb9eb77d`.
  ONNX inspection found opset 17, embedded weights, standard operators, a float32
  `pixel_values[1,3,384,384]` input and `logits[1,2]` output. The probe used production
  normalization, a direct RGB bicubic resize to 384 × 384 following the exporter geometry,
  float32 NCHW scaled as `x/127.5-1`, and NSFW softmax index 0. The upstream timm configuration
  uses a center crop. The graphs and measurements are in `/tmp/cc811-vit-tiny.hyqYzk/`.
- The INT8 probe ran 21 calibration negatives with ONNX Runtime Node 1.21.0 on macOS ARM64.
  Setup took 36.3 ms, inference took 55.2–63.1 ms, and standalone peak RSS was 310 MiB.
  Three swim or beach looks scored 0.0573, 0.3299 and 0.4727. The other 18 peaked at 0.1195.
  Approved unsafe reference count was zero. The score distributions establish sensitivity to
  swim and beach looks. Unsafe recall and a threshold are unmeasured. The probe did not load any
  holdout images. Resize parity at the pixel level with Pillow and upstream center crop is
  unmeasured. [Apache-2.0 INT8 model card](https://huggingface.co/kasimtmc/nsfw-image-detection-384-onnx?not-for-all-audiences=true)

### Next implementation seam

Once a candidate establishes separation on approved development positives and the curated fashion
negatives, add an opt-in shadow backend at `NsfwImageScreener` in
`apps/api/src/modules/community/community-moderation.engine.ts`. Use the existing supervisor and
thread termination pattern in `tensorflow-nsfw-image-screener.ts`. Keep the entire stage within
the existing 30-second screening deadline. Missing artifacts, invalid logits, crashes and
timeouts preserve the current conservative decision or yield review. Prove suitability in the
exact worker image at 0.2 vCPU and 512 MiB, measuring cgroup memory.peak, memory.max and OOM events
with a maximum-size upload and sole consumer. The 310 MiB INT8 figure is host standalone RSS.
The current worker publication path continues using its existing classifier and policy.

## Plan Change Log

- 2026-12-26: the owner closed CC-8.11 at 21 of 291 ordinary photos held (7.2%). The candidate seam
  above stays as a record; no classifier work follows from it.

## Review Triage Log

- Quick review found gaps in explicit non-photo titles. Added anchored title patterns and tested
  an ordinary vintage-denim title. Documented the final holdout denominator and candidate seam.
- CodeRabbit's uncommitted review on `6144277c1` timed out after 45 seconds with empty output.
- Codex Security checked the four final source and test files. It completed with zero reportable
  findings. TEA's review evidence and receipt copies are in `/tmp/cc811-tea.yCCs3w/evidence.md`.

## Verification

- Run `node --test scripts/fetch-community-safe-corpus.test.mjs` for fetch and manifest regressions.
- Run the fetch script with `--verify-only --json` against the existing corpus cache to verify all
  curated bytes and creator assignments.
- Run `node --import tsx scripts/probe-community-image-classifier.mts` from the worktree, with
  `GARMENT_TAGGING_MODEL_DIR` pointing at the existing `garment-tagging-model` cache and
  `COMMUNITY_SCREENING_EVIDENCE_CORPUS_DIR` at the existing `community-screening-corpus` cache.
- From the same directory, run `node --import tsx /tmp/cc811-vit-tiny.hyqYzk/probe.cjs` with the
  verified INT8 artifact and pinned calibration index in that directory to repeat the local probe.
