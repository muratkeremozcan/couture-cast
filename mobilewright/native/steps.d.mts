import type { Device, Screen } from '@mobilewright/core'
import type { PreviewDigestResult } from './evidence.mjs'

export interface ShareCardCopy {
  saved: string
  saving: string
  shareClosed: string
  shared: string
  sentToApp: string
}

export declare const DEFAULT_SHARE_COPY: Readonly<ShareCardCopy>

export type StepPollFn = <T>(
  command: () => Promise<T>,
  predicate: (value: T) => boolean,
  options?: Record<string, unknown>
) => Promise<T>

export interface StepSession {
  device: Device
  screen: Screen
  bundleId: string
  platform?: string
}

export declare function openApp(
  session: StepSession,
  options?: { timeout?: number; poll?: StepPollFn }
): Promise<void>

export declare function setLocale(
  session: StepSession,
  options?: { locale?: string }
): Promise<void>

export declare function signInMember(
  session: StepSession,
  options: {
    email: string
    getCode: (
      email: string,
      sinceMs: number
    ) => Promise<string | undefined> | string | undefined
    locale?: string
    poll?: StepPollFn
    settingsTimeout?: number
    codeTimeout?: number
  }
): Promise<void>

export declare function openTabs(session: StepSession): Promise<void>

export declare function waitForLoadedPreview(
  screen: Screen,
  options?: {
    timeout?: number
    excludeDigest?: string | null
    expectedDigest?: string | null
    poll?: StepPollFn
  }
): Promise<PreviewDigestResult>

export declare function expandTodayOutfitDetails(
  session: StepSession,
  options?: { timeout?: number }
): Promise<void>

export declare function openOutfitShareCard(
  session: StepSession,
  options?: { timeout?: number; poll?: StepPollFn }
): Promise<PreviewDigestResult>

export declare function toggleWatermarkRoundTrip(
  session: StepSession,
  options?: { timeout?: number; poll?: StepPollFn }
): Promise<{
  initialDigest: string | null
  toggledDigest: string | null
  restoredDigest: string | null
}>

export declare function saveShareCard(
  session: StepSession,
  options?: { copy?: ShareCardCopy; timeout?: number; poll?: StepPollFn }
): Promise<PreviewDigestResult>

export declare function cancelShareSheet(
  session: StepSession,
  options?: { copy?: ShareCardCopy; timeout?: number; poll?: StepPollFn }
): Promise<PreviewDigestResult>

export declare function chooseShareReceiver(
  session: StepSession,
  options?: {
    receiverLabel?: string
    timeout?: number
    maxSwipes?: number
    poll?: StepPollFn
  }
): Promise<PreviewDigestResult>

export declare function closeShareCard(
  session: StepSession,
  options?: { timeout?: number }
): Promise<void>

export declare const MAESTRO_STEP_MAP: Readonly<
  Record<
    string,
    (session: StepSession, options?: Record<string, unknown>) => Promise<unknown>
  >
>

export declare function runStep(
  session: StepSession,
  flow: string,
  options?: Record<string, unknown>
): Promise<unknown>

export interface StepRunner {
  (flow: string, options?: Record<string, unknown>): Promise<unknown>
  readonly session: StepSession
  readonly steps: typeof MAESTRO_STEP_MAP
}

export declare function createStepRunner(
  session: StepSession,
  defaults?: Record<string, unknown>
): StepRunner
