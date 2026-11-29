import type { FaceCover } from './share-card-face-privacy'

const FACE_DETECTION_SIZE = 128
export type FaceDetectionTile = {
  bounds: FaceCover
  rgba: Uint8ClampedArray<ArrayBuffer>
}
export type FaceDetectionResult = { faces: FaceCover[] } | { failed: true }

const workerTimeoutMs = 6_000
const tileCoverage = 0.56

function samplePhoto(image: HTMLImageElement, photo: FaceCover): FaceDetectionTile[] {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = FACE_DETECTION_SIZE
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!context) throw new Error('face_detection_unavailable')
  const width = Math.ceil(photo.width * tileCoverage)
  const height = Math.ceil(photo.height * tileCoverage)
  const upperRight = photo.x + photo.width - width
  const lowerLeft = photo.y + photo.height - height
  const tiles = [
    photo,
    { x: photo.x, y: photo.y, width, height },
    { x: upperRight, y: photo.y, width, height },
    { x: photo.x, y: lowerLeft, width, height },
    { x: upperRight, y: lowerLeft, width, height },
  ]
  return tiles.map((bounds) => {
    const { x, y, width, height } = bounds
    context.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height)
    return { bounds, rgba: context.getImageData(0, 0, canvas.width, canvas.height).data }
  })
}

/** Loaded only on a Hide faces request. The worker receives bounded local pixel samples. */
export async function detectShareCardFacesInWorker(
  image: HTMLImageElement,
  photo: FaceCover,
  signal: AbortSignal
): Promise<FaceCover[]> {
  signal.throwIfAborted()
  const tiles = samplePhoto(image, photo)
  const worker = new Worker(
    new URL('./share-card-face-detector.worker.ts', import.meta.url),
    {
      type: 'module',
    }
  )
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', fail)
      worker.terminate()
    }
    const fail = () => {
      finish()
      reject(new Error('face_detection_unavailable'))
    }
    const timer = setTimeout(fail, workerTimeoutMs)
    signal.addEventListener('abort', fail, { once: true })
    worker.onerror = (event) => {
      event.preventDefault()
      fail()
    }
    worker.onmessageerror = fail
    worker.onmessage = ({ data }: MessageEvent<FaceDetectionResult>) => {
      if (!data || !('faces' in data) || !Array.isArray(data.faces)) {
        fail()
        return
      }
      finish()
      resolve(data.faces)
    }
    try {
      worker.postMessage(
        tiles,
        tiles.map(({ rgba }) => rgba.buffer)
      )
    } catch {
      fail()
    }
  })
}
