export type ShareCardFaceRenderer = {
  render: (original: string, rectangles: number[], rgb: number) => Promise<string>
}

export function shareCardFaceRenderer(): ShareCardFaceRenderer | null {
  return null
}
