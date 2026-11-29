export function loadBlazeFace(
  modelUrl: string,
  inputSize: number
): Promise<{
  estimate(
    rgba: Uint8ClampedArray<ArrayBuffer>
  ): Promise<{ topLeft: [number, number]; bottomRight: [number, number] }[]>
  dispose(): void
}>
