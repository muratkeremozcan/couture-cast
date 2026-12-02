/**
 * Expo Go asks for a manifest signed with the expo-root key. Online, the Expo CLI then looks up the
 * Expo account to fetch a development certificate; with no login under CI it prompts and throws, so
 * Metro answered Expo Go with HTTP 500 and the project never loaded (ios-expo-go in runs 40992501585
 * to 41062052727). Offline, the CLI serves the manifest unsigned with an anonymous scope key, which
 * Expo Go loads. The owned Metro never needs an Expo account, on any platform.
 */
const OFFLINE_ENV = Object.freeze({ EXPO_OFFLINE: '1' })

/**
 * Story 6.15b (Expo SDK 55): `expo start --localhost` in @expo/cli 55 passes host 'localhost' to
 * Metro's listen(), where 54 passed none. Node resolves 'localhost' to ::1 first on macOS and on
 * the Ubuntu runners, so Metro listened on [::1]:8089 only and every IPv4 client (the harness's
 * curl to 127.0.0.1:8089, adb reverse, the simulator) was refused: curl exit 7 in every Android
 * live font and Test Store leg of run 46815846004. IPv4-first resolution binds 127.0.0.1, which
 * the manifest also names as the bundle origin.
 */
const IPV4_FIRST = '--dns-result-order=ipv4first'

/**
 * Environment of the owned dev Metro. Expo bundles `import()` targets lazily in dev, so the
 * first use of a dynamically imported module (expo-media-library on the first Save) built a
 * 13.8 s bundle mid-flow in CI run 40726798107. On iOS, where warm-metro.mjs builds the whole
 * bundle before the first flow, lazy bundling is disabled so every module is in that bundle.
 * Other platforms keep Expo's default: Android lanes do not warm Metro.
 */
export const metroServerEnv = (
  buildEnv,
  platform,
  inheritedNodeOptions = process.env.NODE_OPTIONS
) => ({
  ...buildEnv,
  ...(platform === 'ios' ? { EXPO_NO_METRO_LAZY: '1' } : {}),
  ...OFFLINE_ENV,
  NODE_OPTIONS: [buildEnv.NODE_OPTIONS ?? inheritedNodeOptions, IPV4_FIRST]
    .filter(Boolean)
    .join(' '),
})

/**
 * Metro's transform workers are separate Node processes that stay resident after the bundle is
 * built (two of 515 to 630 MB each in CI runs 21 and 22, next to the 670 MB server). On the 3 CPU
 * 7 GB iOS host that memory is paged out under the simulator. One worker runs the transforms in
 * the server process: the cold bundle takes about twice as long (21 s of 2232 modules), before
 * any flow starts, and the resident total drops by about 0.4 GB (measured locally with --clear).
 */
export const metroServerArgs = (platform) =>
  platform === 'ios' ? ['--max-workers', '1'] : []
