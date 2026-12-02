// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
/**
 * Review (CodeRabbit, PR 344): when `scripts/run-maestro.mjs` may reuse an Expo dev server that
 * is already running. A member bundle bakes `EXPO_PUBLIC_E2E_ACCESS_TOKEN` in when Metro starts.
 * A run that provisions its own member gets a token no running server can carry, so reusing one
 * would run every flow as an earlier run's member, whose state this run's hooks never touch.
 *
 * - signed-out: always its own server (a running one may carry a member token).
 * - member with a freshly provisioned identity: always its own server, waiting only on its port.
 * - member with an external identity (MOBILE_E2E_SKIP_API=1): the token comes from the
 *   environment a running server was started with, so it may be reused as before.
 *
 * @param {{ signedOut: boolean, startServer: boolean, provisionsIdentity: boolean }} run
 * @returns {{ mayReuseRunning: boolean, ownPortOnly: boolean }}
 */
export function expoServerReusePolicy({ signedOut, startServer, provisionsIdentity }) {
  if (signedOut) {
    if (!startServer)
      throw new Error(
        'Signed-out mode starts its own Expo dev server: MOBILE_E2E_SKIP_SERVER=1 would reuse a bundle that may carry a member token.'
      )
    return { mayReuseRunning: false, ownPortOnly: true }
  }
  if (provisionsIdentity) {
    if (!startServer)
      throw new Error(
        'This run provisions its own member, so MOBILE_E2E_SKIP_SERVER=1 would reuse a bundle that bakes another run’s access token. Let this run start its own server (drop MOBILE_E2E_SKIP_SERVER=1), or pass MOBILE_E2E_SKIP_API=1 with the identity that server was started with.'
      )
    return { mayReuseRunning: false, ownPortOnly: true }
  }
  return { mayReuseRunning: startServer, ownPortOnly: false }
}
