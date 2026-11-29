import { loadBlazeFace } from './share-card-blazeface.mjs'
import type { FaceCover } from './share-card-face-privacy'
import type { FaceDetectionResult, FaceDetectionTile } from './share-card-face-detector'

const inputSize = 128
const modelUrl = '/share-card-model/blazeface-v1/model.json'

function toFaceCover(
  bounds: FaceCover,
  topLeft: [number, number],
  bottomRight: [number, number]
): FaceCover {
  const scaleX = bounds.width / inputSize
  const scaleY = bounds.height / inputSize
  return {
    x: bounds.x + topLeft[0] * scaleX,
    y: bounds.y + topLeft[1] * scaleY,
    width: (bottomRight[0] - topLeft[0]) * scaleX,
    height: (bottomRight[1] - topLeft[1]) * scaleY,
  }
}

const area = ({ width, height }: FaceCover) => width * height

function sameFace(a: FaceCover, b: FaceCover) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return width > 0 && height > 0 && width * height >= 0.6 * Math.min(area(a), area(b))
}

async function detect(tiles: FaceDetectionTile[]) {
  const model = await loadBlazeFace(modelUrl, inputSize)
  const faces: FaceCover[] = []
  try {
    for (const { bounds, rgba } of tiles) {
      for (const { topLeft, bottomRight } of await model.estimate(rgba)) {
        faces.push(toFaceCover(bounds, topLeft, bottomRight))
      }
    }
  } finally {
    model.dispose()
  }

  const unique: FaceCover[] = []
  for (const face of faces.sort((a, b) => area(b) - area(a))) {
    if (!unique.some((other) => sameFace(face, other))) unique.push(face)
  }
  // Cover a margin around the model's tight face crop.
  return unique.map(({ x, y, width, height }) => ({
    x: x - width * 0.15,
    y: y - height * 0.2,
    width: width * 1.3,
    height: height * 1.4,
  }))
}

globalThis.onmessage = async ({ data }: MessageEvent<FaceDetectionTile[]>) => {
  try {
    const faces = await detect(data)
    globalThis.postMessage({ faces } satisfies FaceDetectionResult)
  } catch {
    globalThis.postMessage({ failed: true } satisfies FaceDetectionResult)
  }
}
