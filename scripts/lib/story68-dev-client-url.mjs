// The Story 6.8 development client loads its own Metro over loopback.
const DEV_CLIENT_URL = 'couturecast-story68://expo-development-client/'
const METRO_URL = encodeURIComponent('http://127.0.0.1:8089')

export function story68DevClientUrl({ disableMenuAutoLaunch = false } = {}) {
  const link = `${DEV_CLIENT_URL}?url=${METRO_URL}`
  // Expo SDK 58 applies this to the current process before loading the bundle.
  return disableMenuAutoLaunch ? `${link}&__expo_disable_auto_launch=1` : link
}
