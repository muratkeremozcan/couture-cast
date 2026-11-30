/** Browser/production-neutral surface. Native test fixtures require the isolated app identity. */
export function shareCardPreviewTestId(loaded: boolean, _digest: string) {
  return loaded ? 'share-card-preview-loaded' : 'share-card-preview'
}
export function shareCardNativeEncoderTestId(
  _usedNativeEncoder: boolean
): string | undefined {
  return undefined
}
export function startShareCardNativeFixture(): () => void {
  return () => undefined
}
export const shareCardFixtureEvidenceEnabled = () => false
export const consumeShareCardEncoderFailureFixture = () => false
export function shareCardFixtureMode(): string {
  return 'real'
}
export function runShareCardNativeAdapter(
  _fileUri: string,
  save: () => Promise<void>
): Promise<void> {
  return save()
}

export function runShareCardNativeShare(share: () => Promise<unknown>): Promise<unknown> {
  return share()
}

export function waitShareCardNativePreparation(
  _signal: AbortSignal,
  _purpose?: 'preview' | 'save' | 'share'
): Promise<void> {
  return Promise.resolve()
}
