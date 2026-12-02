// Expo SDK 55 (story 6.15b): @expo/log-box reads the dev server through React Native's
// Flow-typed `Libraries/Core/Devtools/getDevServer` behind a runtime `process.env.EXPO_OS`
// check that Metro inlines and Vite does not, so the optimizer followed the require and failed
// to parse Flow. These suites render on web, where Expo reads the page origin instead; the stub
// answers like a browser bundle served by the dev server.
export default function getDevServer() {
  return {
    url: `${window.location.origin}/`,
    fullBundleUrl: '',
    bundleLoadedFromServer: true,
  }
}
