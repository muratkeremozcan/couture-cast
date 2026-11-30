export type ShareCardEncoderMetrics = Readonly<{
  elapsedMs: number
  beforeKiB: number
  peakKiB: number
}>
export type ShareCardDetectorProbe = {
  elapsedMs: number
  boxes: { x: number; y: number; width: number; height: number }[]
}
export type ShareCardFaceRenderer = {
  render: (original: string, rectangles: number[], rgb: number) => Promise<string>
  renderWithMetrics?: (
    original: string,
    rectangles: number[],
    rgb: number
  ) => Promise<{ pngBase64: string; metrics: ShareCardEncoderMetrics }>
  probeFaceDetector?: (original: string) => Promise<ShareCardDetectorProbe>
}

export function shareCardFaceRenderer(): ShareCardFaceRenderer | null {
  return null
}
