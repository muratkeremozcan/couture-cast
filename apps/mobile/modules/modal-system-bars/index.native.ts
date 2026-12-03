import { requireOptionalNativeModule } from 'expo-modules-core'
interface ModalSystemBarsModule {
  setDarkStatusBar(tag: number): Promise<boolean>
  setActivityStatusBar?(darkIcons: boolean): Promise<boolean>
}
const module = () => requireOptionalNativeModule<ModalSystemBarsModule>('ModalSystemBars')
export function modalSystemBarsAvailable(): boolean {
  return module() !== null
}
export function setModalDarkStatusBar(tag: number): Promise<boolean> | null {
  return module()?.setDarkStatusBar(tag) ?? null
}

export function activityStatusBarAvailable(): boolean {
  return typeof module()?.setActivityStatusBar === 'function'
}

export function setActivityStatusBar(darkIcons: boolean): Promise<boolean> | null {
  return module()?.setActivityStatusBar?.(darkIcons) ?? null
}
