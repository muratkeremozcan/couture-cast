// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// The upgrade journey proves that Home shows the ritual the previous build cached, so while it
// looks, the API must not answer Home. Stopping the whole process (SIGSTOP) also stopped the
// profile read every cold start verifies its stored session with (native-session.ts
// acceptSession); Home then says the session is unavailable and never reaches its cache, on the
// published predecessors as on this head. So the API holds every request except that read:
// SIGUSR2 starts the hold and SIGCONT ends it, answering what is still connected.
import http from 'node:http'

export const HOLD_SIGNAL = 'SIGUSR2'
export const RELEASE_SIGNAL = 'SIGCONT'
/** The one route answered during a hold: the check that the stored session is still a member. */
export const SESSION_CHECK = '/api/v1/user/profile'

const isSessionCheck = (request) =>
  (request.method === 'GET' || request.method === 'OPTIONS') &&
  String(request.url).split('?')[0] === SESSION_CHECK

/** Installs the hold on every HTTP server of this process; returns what removes it. */
export function installApiHold({ signals = process, Server = http.Server } = {}) {
  const emit = Server.prototype.emit
  let held = null
  Server.prototype.emit = function (event, ...args) {
    if (
      held &&
      (event === 'request' || event === 'upgrade') &&
      !(event === 'request' && isSessionCheck(args[0]))
    ) {
      held.push(() => {
        if (!args[0].socket.destroyed) emit.call(this, event, ...args)
      })
      return true
    }
    return emit.call(this, event, ...args)
  }
  const hold = () => {
    held ??= []
  }
  const release = () => {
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
