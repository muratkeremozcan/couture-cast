// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// The upgrade journey proves that Home shows the ritual the previous build cached, so while it
// looks, the API must not answer Home. Stopping the whole process (SIGSTOP) also stopped the
// profile read every cold start verifies its stored session with (native-session.ts
// acceptSession); Home then says the session is unavailable and never reaches its cache, on the
// published predecessors as on this head. So the API holds every request except that read:
// SIGUSR2 starts the hold and SIGCONT ends it, answering what is still connected.
//
// A delivered signal does not mean the hold is in force: this process still has to run its handler,
// and an answer already under way would reach Home live. So the API writes `file` once it holds
// and nothing but a session check is still being answered, and the runner waits for that.
import fs from 'node:fs'
import http from 'node:http'

export const HOLD_SIGNAL = 'SIGUSR2'
export const RELEASE_SIGNAL = 'SIGCONT'
/** The one route answered during a hold: the check that the stored session is still a member. */
export const SESSION_CHECK = '/api/v1/user/profile'

/** The confirmation's name in the harness directory. */
export const HOLD_FILE = 'api-hold.json'

/** Whether the API says its hold is in force. */
export function holdConfirmed(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).held === true
  } catch {
    return false
  }
}

const isSessionCheck = (request) =>
  (request.method === 'GET' || request.method === 'OPTIONS') &&
  String(request.url).split('?')[0] === SESSION_CHECK

/** Installs the hold on every HTTP server of this process; returns what removes it. */
export function installApiHold({ signals = process, Server = http.Server, file } = {}) {
  const emit = Server.prototype.emit
  const underWay = new Set()
  let held = null
  const confirm = () => {
    if (!file || !held || underWay.size > 0) return
    // Renamed into place, so the runner never reads half of it.
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ held: true }), { mode: 0o600 })
    fs.renameSync(`${file}.tmp`, file)
  }
  const track = (response) => {
    underWay.add(response)
    response.once('close', () => {
      underWay.delete(response)
      confirm()
    })
  }
  Server.prototype.emit = function (event, ...args) {
    const live = event === 'request' && isSessionCheck(args[0])
    if (held && !live && (event === 'request' || event === 'upgrade')) {
      held.push(() => {
        if (!args[0].socket.destroyed) this.emit(event, ...args)
      })
      return true
    }
    if (event === 'request' && !live) track(args[1])
    return emit.call(this, event, ...args)
  }
  const hold = () => {
    held ??= []
    confirm()
  }
  const release = () => {
    if (file) fs.rmSync(file, { force: true })
    const waiting = held ?? []
    held = null
    for (const answer of waiting) answer()
  }
  signals.on(HOLD_SIGNAL, hold)
  signals.on(RELEASE_SIGNAL, release)
  return () => {
    signals.removeListener(HOLD_SIGNAL, hold)
    signals.removeListener(RELEASE_SIGNAL, release)
    release()
    Server.prototype.emit = emit
  }
}
