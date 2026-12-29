# Maestro history before the experiment

Collected 2026-12-29 at `e96915e05bf010ee5e5c4f6461ada2f4fcc9ee51`.
The PR suite passed 28 of 30 times (93.3%).
Two failures in 30 give a Wilson 95% interval of 1.8% to 21.3% for suite failure.
The sample spans different commits and suite sizes.
It cannot establish a flake rate or estimate a driver effect.

## PR workflows

The [PR workflow](https://github.com/muratkeremozcan/couture-cast/actions/workflows/pr-mobile-e2e.yml)
had 58 completed pull request events from run 1638 back through 1562.
The last 30 that executed the Android suite comprise 21 runs with 15 shards and nine with 14.
The other 25 were cancelled and three skipped Android.
All 58 had one GitHub attempt.

| Duration                                  | Samples |     p50 |     p95 |
| ----------------------------------------- | ------: | ------: | ------: |
| Workflow wall time                        |      30 |  40m00s | 117m26s |
| Sum of job durations per workflow         |      30 | 210m07s | 216m50s |
| Device job queue                          |     441 |  14m16s |  52m30s |
| Device job execution                      |     441 |  14m09s |  16m12s |
| Device job start to first flow invocation |     441 |   7m16s |   8m07s |

For example, [run 1627](https://github.com/muratkeremozcan/couture-cast/actions/runs/52032845440)
took 130m25s.
[Shard 12](https://github.com/muratkeremozcan/couture-cast/actions/runs/52032845440/job/160891612953)
waited 84m49s and ran for 12m59s.
Changing drivers alone leaves the queue problem open.

All 441 device job logs contained a suite result.
There were 1,180 PASS and two FAIL records, with zero runner RETRY markers.
The 1,212 flow invocations include a second leg for each guest conversion.
Command-level waits and retries inside YAML are outside this count.

- [Run 1594, shard 11](https://github.com/muratkeremozcan/couture-cast/actions/runs/51898263704/job/160455817369)
  failed to locate `palette-advisor-consent-grant` in `palette-advisor-entitled.yaml`.
- [Run 1567, shard 4](https://github.com/muratkeremozcan/couture-cast/actions/runs/51805820872/job/160159510081)
  failed the visibility assertion for `style-closet-look` in `style-my-closet.yaml`.

Both are locator or assertion symptoms with unknown cause.
Neither failure identifies a confirmed product regression or driver problem.

## Android native failures

The three most recent failed scheduled runs and the dispatch cited in
[PR 385](https://github.com/muratkeremozcan/couture-cast/pull/385) were inspected separately.
Three jobs stopped at command 22, `inputTextCommand`, while entering the email address in
[signin-request.yaml](../../../../maestro/story65/signin-request.yaml).
Their host artifacts report `driver-connection`, classification `unknown`, and unavailable
hierarchy and screenshot.
The evidence leaves keyboard, app and driver causality open.

| UTC    | Job                                                                                                        | Leg              | Flow duration | Host artifact                                                                                                 |
| ------ | ---------------------------------------------------------------------------------------------------------- | ---------------- | ------------: | ------------------------------------------------------------------------------------------------------------- |
| Dec 29 | [101](https://github.com/muratkeremozcan/couture-cast/actions/runs/52511315930/job/162457530190)           | Debug community  |     193485 ms | [18141518376](https://github.com/muratkeremozcan/couture-cast/actions/runs/52511315930/artifacts/18141518376) |
| Dec 28 | [100](https://github.com/muratkeremozcan/couture-cast/actions/runs/52293127102/job/161721301825)           | Debug composer   |     193078 ms | [18049883786](https://github.com/muratkeremozcan/couture-cast/actions/runs/52293127102/artifacts/18049883786) |
| Dec 26 | [92, attempt 1](https://github.com/muratkeremozcan/couture-cast/actions/runs/52008249474/job/160804268803) | Release settings |     193187 ms | [17937950895](https://github.com/muratkeremozcan/couture-cast/actions/runs/52008249474/artifacts/17937950895) |

PR 385 records an unsuccessful in-job repeat for the Dec 26 dispatch.
The later [GitHub rerun](https://github.com/muratkeremozcan/couture-cast/actions/runs/52008249474/job/160869742854)
passed that leg.
The two scheduled failures share the current checkout SHA.

[Dec 25, run 87](https://github.com/muratkeremozcan/couture-cast/actions/runs/51774291687)
had 14 failing jobs across five font proofs, six Test Store journeys, two upgrades and
one build check (`minified_debuggable_revenuecat_shrunk`).
Their underlying causes remain unassigned.
This sample deliberately selects failures and cannot yield a native failure rate.

## Reproduce the snapshot

[Attempt data](attempts.csv) joins [job data](jobs.csv) on run ID and attempt.
Run the following from this folder with Python 3 to check the PR counts and nearest-rank
percentiles in seconds.

```python
import csv
import math

def rows(path):
    with open(path) as source:
        return list(csv.DictReader(source))

runs = [r for r in rows("attempts.csv") if r["cohort"] == "executed"]
ids = {(r["run"], r["attempt"]) for r in runs}
jobs = [j for j in rows("jobs.csv") if (j["run"], j["attempt"]) in ids
        and j["name"].startswith("mobile-e2e-android")]
assert len(ids) == 30 and len(jobs) == 441
assert sum(r["status"] == "success" for r in runs) == 28
for key in ["pass_flows", "fail_flows", "retry_markers", "commands"]:
    print(key, sum(int(j[key]) for j in jobs))
for key in ["wall_s", "job_s", "queue_s", "run_s", "first_flow_s"]:
    values = sorted(int(x[key]) for x in (runs if key in runs[0] else jobs))
    print(key, *(values[math.ceil(len(values)*p)-1] for p in (0.5, 0.95)))
```

For source verification use `gh api` under `repos/{owner}/{repo}/actions/`.
List `workflows/pr-mobile-e2e.yml/runs?event=pull_request&status=completed&per_page=100`
and `workflows/android-native.yml/runs?status=completed&per_page=100`.
For each ID and attempt, read `runs/{id}/attempts/{attempt}`, its `/jobs?per_page=100`
and `/logs`.
Use each top-level device job text file once.
Count `[maestro:runner]` markers for PASS, FAIL, RETRY and Running Maestro flow.
Use the first such flow launch timestamp at whole-second precision.
Inspect `native-flow-diagnostics-android.json` inside each cited artifact before expiry.

Workflow time spans creation to update.
Queue spans job creation to start and execution spans start to completion.
Job seconds sum available execution durations including lanes and reporting.
Cancelled jobs can have synthetic timestamps, so their durations are excluded from the table.
Blank cells mean missing or inapplicable data.
The 18 jobs carried into run 92 attempt 2 with identical names and original timestamps
are counted only on attempt 1.
These elapsed times omit billing adjustments and the first launch predates the first assertion.
