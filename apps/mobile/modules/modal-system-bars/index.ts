export function modalSystemBarsAvailable(): boolean {
  return false
}
export function setModalDarkStatusBar(_tag: number): Promise<boolean> | null {
  return null
}

export function activityStatusBarAvailable(): boolean {
  return false
}

export function setActivityStatusBar(_darkIcons: boolean): Promise<boolean> | null {
  return null
}
