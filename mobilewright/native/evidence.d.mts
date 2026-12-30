import type { ViewNode } from '@mobilewright/protocol'
import type { SpawnSyncOptions, SpawnSyncReturns } from 'node:child_process'

export declare function sha256(bytes: Uint8Array | Buffer): string
export declare function isSha256(value: unknown): value is string

export interface PreviewDigestResult {
  loaded: boolean
  digest: string | null
}

export declare function readPreviewDigestFromTree(
  nodes: readonly ViewNode[]
): PreviewDigestResult

export declare function parseAndroidMediaPaths(queryOutput: string): string[]

export type ExecFn = (binary: string, args: string[]) => string
export type SpawnFn = (
  binary: string,
  args: string[],
  options?: SpawnSyncOptions
) => SpawnSyncReturns<Buffer>

export declare function listAndroidSavedShareCards(options: {
  adb?: string
  device: string
  exec?: ExecFn
}): string[]

export declare function pullAndroidFile(options: {
  adb?: string
  device: string
  remotePath: string
  exec?: ExecFn
}): Buffer

export declare function clearSavedCardRecord(harnessDir: string): void
export declare function readApprovedReleaseDigest(harnessDir: string): string

export interface SavedShareCardProof {
  path: string
  sha256: string
  bytes: number
  exactOneNewAsset: true
  featureCacheEmpty: true
}

export declare function verifySavedShareCard(options: {
  beforePaths: string[]
  afterPaths: string[]
  expectedSha256: string
  readFile: (filePath: string) => Buffer | Uint8Array | Promise<Buffer | Uint8Array>
  checkCache: () => void | Promise<void>
  validatePng?: (bytes: Uint8Array) => void
}): Promise<SavedShareCardProof>

export declare function verifyAndroidSavedShareCard(options: {
  adb?: string
  device: string
  appId?: string
  release?: boolean
  beforePaths: string[]
  expectedSha256: string
  exec?: ExecFn
}): Promise<SavedShareCardProof>

export declare function clearAndroidReceiverArtifact(options: {
  adb?: string
  device: string
  receiverPackage?: string
  exec?: ExecFn
}): void

export declare function readAndroidReceiverArtifact(options: {
  adb?: string
  device: string
  receiverPackage?: string
  spawn?: SpawnFn
}): Buffer | null

export interface ReceivedShareCardProof {
  sha256: string
  bytes: number
}

export declare function verifyReceivedShareCard(options: {
  readBytes: () => Buffer | Uint8Array | null | Promise<Buffer | Uint8Array | null>
  expectedSha256: string
  validatePng?: (bytes: Uint8Array) => void
}): Promise<ReceivedShareCardProof>

export declare function verifyAndroidReceivedShareCard(options: {
  adb?: string
  device: string
  receiverPackage?: string
  expectedSha256: string
  spawn?: SpawnFn
}): Promise<ReceivedShareCardProof>
