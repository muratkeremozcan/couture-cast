/** The ports built into the app. On the device they never change. */
export const DEVICE_PORTS = { api: 4088, auth: 23068 }

/**
 * The host ports of one run. An Android emulator reaches them through `adb reverse`, so each
 * emulator gets its own set and several runs share one Mac. An iOS simulator shares the Mac's own
 * network, so it takes the app's ports and only one iOS run fits. All sit below 32768, where no
 * outgoing connection can hold them.
 */
export function hostPorts(target) {
  if (target === 'ios') return { ...DEVICE_PORTS, weather: 4086, driver: 12000 }
  const run = Number(target.slice('emulator-'.length)) - 5554
  return {
    api: 24100 + run,
    auth: 24300 + run,
    weather: 24500 + run,
    driver: 24700 + run,
  }
}
