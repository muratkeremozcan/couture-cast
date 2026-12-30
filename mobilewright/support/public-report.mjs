// The line a run prints and CI uploads. Only the fields named here are published.
import { redact, refusePrivate } from './public-text.mjs'

const seconds = (ms) => (ms === undefined ? undefined : Math.round(ms) / 1000)

/** How long an iOS simulator took to be ready, and the load of its Mac meanwhile. */
function simulatorFields({ runtime, bootMs, readyMs, agentDownloads, settled }, text) {
  const wait = (record) =>
    record && {
      outcome: record.outcome,
      startLoad1: record.startLoad1,
      load1: record.load1,
      waitedSeconds: record.waitedSeconds,
      quietError: text(record.quietError),
    }
  return {
    runtime,
    bootSeconds: seconds(bootMs),
    readySeconds: seconds(readyMs),
    agentDownloads,
    afterBoot: wait(settled.afterBoot),
    afterInstall: wait(settled.afterInstall),
  }
}

/** @param {any} report what `run.mjs` collected @param {string} directory */
function publicFields(report, directory) {
  const text = (value) => value && redact(value, directory).slice(0, 300)
  const { selected, expected, unexpected, flaky, skipped, duration, passed } =
    report.tests ?? {}
  return {
    platform: report.platform,
    arguments: report.testArgs.map(text),
    hash: report.hash,
    revision: report.revision,
    abi: report.abi,
    device: report.device,
    start: report.start,
    end: report.end,
    stage: report.stage,
    exit: report.exit,
    passed: report.passed,
    cleanup: report.cleanup,
    error: text(report.error),
    evidenceError: text(report.evidenceError),
    failures: report.failures.map(({ id, test, step, reason }) => ({
      id,
      test: text(test),
      step: text(step),
      reason: text(reason),
    })),
    tests: report.tests && {
      selected,
      expected,
      unexpected,
      flaky,
      skipped,
      seconds: seconds(duration),
      passed: passed?.map(text),
    },
    ran: report.ran?.map(({ id, status }) => ({ id, status })),
    simulator: report.simulator && simulatorFields(report.simulator, text),
    signIns: report.signIns.map(({ id, retry, outcome, seconds: took, cause }) => ({
      id,
      retry,
      outcome,
      seconds: took,
      cause: text(cause),
    })),
    notRespondingDialogs: report.notRespondingDialogs,
    answeredDialogs: report.answeredDialogs?.map(text),
    recovered: report.recovered,
    steps: report.steps.map(({ step, ms }) => ({ step, seconds: seconds(ms) })),
    setupSeconds: seconds(report.setupMs),
    teardownSeconds: seconds(report.teardownMs),
    memberSetupSeconds: report.memberSetupMs?.map(seconds),
    seconds: seconds(report.durationMs),
  }
}

/**
 * The exact line to print and to upload. It is scanned as it stands. A line that still holds a
 * private value is replaced by one that only says so, and the run fails.
 */
export function publicLine(report, directory) {
  const line = JSON.stringify(publicFields(report, directory))
  try {
    // Hashes and test ids hold other numbers, so only an issued code counts as one.
    refusePrivate('run report', line, directory, { skip: ['code'] })
    return { line, passed: report.passed && report.cleanup }
  } catch (error) {
    const { platform } = report
    const refused = { platform, passed: false, cleanup: false, error: error.message }
    return { line: JSON.stringify(refused), passed: false }
  }
}
