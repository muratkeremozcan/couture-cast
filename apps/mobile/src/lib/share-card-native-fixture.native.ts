import { enableStory68FocusObservation } from '../../modules/accessibility-focus'
import { shareCardFaceRenderer } from '../../modules/share-card-face-renderer'
import { abortError } from '@couture/api-client'
import {
  isShareCardNativeFixtureBuild,
  isShareCardNativeFixtureUrl,
} from './share-card-native-fixture-url'
// Restricted native-adapter fixtures never change API source authorization.
import * as Application from 'expo-application'
import Constants from 'expo-constants'
import * as Linking from 'expo-linking'
import * as FileSystem from 'expo-file-system/legacy'
import { Platform } from 'react-native'
import {
  installShareCardOpenerTrace,
  installShareCardPresentationTrace,
  type ShareCardOpenerEvent,
} from './share-card-presentation-trace'

const fixtureBuild = () =>
  isShareCardNativeFixtureBuild(
    __DEV__,
    Application.applicationId,
    Constants.expoConfig?.extra?.story68NativeFixtures
  )
export const shareCardFixtureEvidenceEnabled = fixtureBuild
const modes = [
  'real',
  'limited',
  'prepare_deferred',
  'authorization_deferred',
  'permission_denied',
  'permission_permanent',
  'storage',
  'cache_failure',
  'face_encode_failure_once',
  'offline',
  'unavailable',
  'deferred',
  // Notification settings fail to load, so the native journey can capture the stalled state.
  'prefs_unavailable',
  // Story 6.9: real authorization and the real file write, then a substituted native result.
  'share_completed_instagram',
  'share_chosen_pinterest',
  'share_target_other',
  'share_closed',
  'share_not_confirmed',
  'share_failed',
  'share_unavailable',
] as const
type Mode = (typeof modes)[number]
let mode: Mode = 'real'
/** Platform-only share modes. On the other platform the mode switch is ignored. */
const platformOnlyModes: Partial<Record<Mode, 'ios' | 'android'>> = {
  share_completed_instagram: 'ios',
  share_chosen_pinterest: 'android',
  share_not_confirmed: 'android',
  share_unavailable: 'android',
}
const acceptsMode = (candidate: Mode) => {
  const only = platformOnlyModes[candidate]
  return only === undefined || only === Platform.OS
}
/** The native result each share mode substitutes, per platform. */
function shareFixtureResult(current: string, os: string): unknown {
  const ios = os === 'ios'
  switch (current) {
    case 'share_completed_instagram':
      return ios ? { target: 'instagram', outcome: 'completed' } : undefined
    case 'share_chosen_pinterest':
      return ios ? undefined : { target: 'pinterest', outcome: 'target_chosen' }
    case 'share_target_other':
      return { target: 'other', outcome: ios ? 'completed' : 'target_chosen' }
    case 'share_closed':
      return { target: 'none', outcome: ios ? 'cancelled' : 'not_confirmed' }
    case 'share_not_confirmed':
      return ios ? undefined : { target: 'none', outcome: 'not_confirmed' }
    case 'share_failed':
      return { target: 'none', outcome: 'failed', code: 'native_error' }
    case 'share_unavailable':
      return ios
        ? undefined
        : { target: 'none', outcome: 'unavailable', code: 'chooser_unavailable' }
    default:
      return undefined
  }
}
const preparationWaiters = new Set<() => void>()
let releasePending: (() => void) | null = null
export function shareCardFixtureMode(): string {
  return fixtureBuild() ? mode : 'real'
}
export function consumeShareCardEncoderFailureFixture() {
  if (shareCardFixtureMode() !== 'face_encode_failure_once') return false
  mode = 'real'
  return true
}

async function runSyntheticFaceDetectorProbe() {
  const directory = FileSystem.documentDirectory
  const renderer = shareCardFaceRenderer()
  if (!directory) return
  const probe = async (name: 'regular' | 'small' | 'blank') => {
    if (!renderer?.probeFaceDetector) return null
    try {
      const original = await FileSystem.readAsStringAsync(
        directory + `story101-detect-${name}.png`,
        { encoding: FileSystem.EncodingType.Base64 }
      )
      return await renderer.probeFaceDetector(original)
    } catch {
      return null
    }
  }
  const regular = await probe('regular')
  const small = await probe('small')
  const blank = await probe('blank')
  await FileSystem.writeAsStringAsync(
    directory + 'story101-detector-probe.json',
    JSON.stringify({ regular, small, blank })
  )
}
export function shareCardPreviewTestId(loaded: boolean, digest: string) {
  if (!loaded) return 'share-card-preview'
  return fixtureBuild()
    ? `share-card-preview-loaded-${digest}`
    : 'share-card-preview-loaded'
}
export function shareCardNativeEncoderTestId(usedNativeEncoder: boolean) {
  return usedNativeEncoder && fixtureBuild()
    ? 'share-card-edited-native-encoder'
    : undefined
}
const OPENER_TRACE_LIMIT = 40
/**
 * The opener trace as a small file in the app's Documents directory, which the harness reads
 * from the simulator container after a failed flow. Writes are chained so they never interleave.
 */
export function openerTraceRecorder(
  directory: string | null,
  write: (uri: string, contents: string) => Promise<void>,
  now: () => number = Date.now
) {
  const events: { e: ShareCardOpenerEvent; t: number; n?: number }[] = []
  let started: number | null = null
  let pending: Promise<void> = Promise.resolve()
  return (event: ShareCardOpenerEvent, length?: number) => {
    if (!directory) return
    started ??= now()
    // A length is a small count; anything else is dropped so no input text can ride along.
    const n =
      typeof length === 'number' && Number.isSafeInteger(length) && length >= 0
        ? Math.min(length, 99)
        : undefined
    events.push(
      n === undefined
        ? { e: event, t: now() - started }
        : { e: event, t: now() - started, n }
    )
    if (events.length > OPENER_TRACE_LIMIT) events.shift()
    const contents = JSON.stringify({ version: 1, events })
    pending = pending
      .then(() => write(`${directory}cc68-opener-trace.json`, contents))
      .catch(() => undefined)
  }
}
export function startShareCardNativeFixture(): () => void {
  if (!fixtureBuild()) return () => undefined
  // The module also checks Debug and the exact owned bundle before recording.
  void enableStory68FocusObservation()?.catch(() => undefined)
  // CI diagnostics read these closed lifecycle names from logcat after a failed flow.
  installShareCardPresentationTrace((event) =>
    console.info(`[cc68-presentation] ${event}`)
  )
  installShareCardOpenerTrace(
    openerTraceRecorder(FileSystem.documentDirectory, (uri, contents) =>
      FileSystem.writeAsStringAsync(uri, contents)
    )
  )
  const subscription = Linking.addEventListener('url', ({ url }) => {
    if (!isShareCardNativeFixtureUrl(url)) return
    const parsed = new URL(url)
    const next = parsed.searchParams.get('mode')
    if (next === 'face_detector_probe') {
      void runSyntheticFaceDetectorProbe().catch(() => undefined)
      return
    }
    if (next === 'release') {
      for (const release of [...preparationWaiters]) release()
      releasePending?.()
      releasePending = null
      return
    }
    const candidate = modes.find((known) => known === next)
    if (candidate && acceptsMode(candidate)) mode = candidate
  })
  return () => {
    subscription.remove()
    installShareCardPresentationTrace(null)
    installShareCardOpenerTrace(null)
    void enableStory68FocusObservation(false)?.catch(() => undefined)
  }
}
export async function runShareCardNativeAdapter(
  fileUri: string,
  save: () => Promise<void>
): Promise<void> {
  const fixture = shareCardFixtureMode()
  if (fixture === 'storage') throw new Error('storage')
  if (fixture === 'deferred') {
    await new Promise<void>((resolve) => {
      releasePending = resolve
    })
    // A real late native-boundary read proves navigation never deleted the owned file.
    if (!(await FileSystem.getInfoAsync(fileUri)).exists)
      throw new Error('pending_file_missing')
  }
  await save()
}

/**
 * Story 6.9: the share handoff boundary. Authorization and the file write already ran for
 * real; a share mode replaces only the native result, and `real` calls the module.
 */
export function runShareCardNativeShare(share: () => Promise<unknown>): Promise<unknown> {
  const substituted = shareFixtureResult(shareCardFixtureMode(), Platform.OS)
  return substituted === undefined ? share() : Promise.resolve(substituted)
}

export async function waitShareCardNativePreparation(
  signal: AbortSignal,
  purpose?: 'preview' | 'save' | 'share'
): Promise<void> {
  const current = shareCardFixtureMode()
  if (
    current !== 'prepare_deferred' &&
    !(current === 'authorization_deferred' && (purpose === 'save' || purpose === 'share'))
  )
    return
  await new Promise<void>((resolve, reject) => {
    const stop = () => {
      preparationWaiters.delete(release)
      signal.removeEventListener('abort', cancel)
    }
    const release = () => {
      stop()
      resolve()
    }
    const cancel = () => {
      stop()
      reject(abortError('Preparation cancelled'))
    }
    preparationWaiters.add(release)
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
  })
}
