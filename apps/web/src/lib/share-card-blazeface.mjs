import { load } from '@tensorflow-models/blazeface'
import '@tensorflow/tfjs-backend-cpu'
import { ready, setBackend, tensor3d } from '@tensorflow/tfjs-core'

// Keep TensorFlow's ambient WebGPU types inside the worker's model adapter.
export async function loadBlazeFace(modelUrl, inputSize) {
  await setBackend('cpu')
  await ready()
  const model = await load({ modelUrl, maxFaces: 12, scoreThreshold: 0.55 })
  return {
    async estimate(rgba) {
      const rgb = new Uint8Array(inputSize * inputSize * 3)
      for (let to = 0, from = 0; to < rgb.length; to += 3, from += 4) {
        rgb[to] = rgba[from]
        rgb[to + 1] = rgba[from + 1]
        rgb[to + 2] = rgba[from + 2]
      }
      const image = tensor3d(rgb, [inputSize, inputSize, 3], 'int32')
      try {
        return await model.estimateFaces(image, false, false, false)
      } finally {
        image.dispose()
      }
    },
    dispose: () => model.dispose(),
  }
}
