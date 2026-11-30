import { requireOptionalNativeModule } from 'expo-modules-core'
import type { ShareCardFaceRenderer } from './index'

export function shareCardFaceRenderer(): ShareCardFaceRenderer | null {
  return requireOptionalNativeModule<ShareCardFaceRenderer>('ShareCardFaceRenderer')
}
