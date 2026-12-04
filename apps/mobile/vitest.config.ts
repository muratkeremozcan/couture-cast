import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig } from 'vitest/config'
import { transform as esbuildTransform } from 'esbuild'
import { playwright } from '@vitest/browser-playwright' // eslint-disable-line import/no-unresolved

const resolveFromMobile = createRequire(path.join(__dirname, 'package.json')).resolve
/** A package's directory, located through its exported package.json. */
const packageDirectory = (name: string) =>
  path.dirname(resolveFromMobile(`${name}/package.json`))

// expo-constants keeps its web module out of its exports map, so it is located from the
// package's own exported package.json; vitest.expo-env.setup.ts registers it.
const expoConstantsWebModule = path.join(
  packageDirectory('expo-constants'),
  'build/ExponentConstants.web.js'
)

// Story CC-8.5 AC5: expo-linear-gradient picks its view by platform extension
// (`NativeLinearGradient.web.js` on web). Vite does not prefer `.web.js`, so it resolves the
// unsupported-platform shim, which renders a plain View and drops the gradient. The tests point
// the package's own relative import at the web view, the one Expo web and react-native-web run.
const expoLinearGradientDirectory = path.join(
  packageDirectory('expo-linear-gradient'),
  'build'
)
const expoLinearGradientWebView = path.join(
  expoLinearGradientDirectory,
  'NativeLinearGradient.web.js'
)

// The MSW browser shim registers its Service Worker from `/mockServiceWorker.js`. Vitest 4
// resolved that path to msw's worker internally; Vitest 5 dropped it, and the mobile app has
// no public directory, so the path is served here from the installed msw. The worker script
// then always matches the msw version that runs the handlers.
// SDK 56 (react-native-screens 4.26): `components/tabs/host`, `tabs/screen` and
// `gamma/stack/header` re-export modules that exist only as `.ios.js`, `.android.js` and `.web.js`,
// so the prebundle cannot resolve them. Only within react-native-screens, and only when the plain
// file is missing, the relative import resolves to its `.web.js` file, the one Expo web loads.
const reactNativeScreensDirectory = packageDirectory('react-native-screens')
const reactNativeScreensWebVariant = {
  name: 'couture:react-native-screens-web-variant',
  setup(build: {
    onResolve: (
      options: { filter: RegExp },
      callback: (args: { path: string; importer: string }) => { path: string } | undefined
    ) => void
  }) {
    build.onResolve({ filter: /^\.\.?\// }, ({ path: request, importer }) => {
      if (!importer.startsWith(reactNativeScreensDirectory)) return undefined
      const target = path.resolve(path.dirname(importer), request)
      const plain = ['.js', '.ts', '.tsx', '/index.js'].some((suffix) =>
        existsSync(target + suffix)
      )
      if (plain || existsSync(target)) return undefined
      const web = `${target}.web.js`
      return existsSync(web) ? { path: web } : undefined
    })
  },
}

const expoCoreDirectory = packageDirectory('expo-modules-core')
const expoCoreGlobal = path.join(expoCoreDirectory, 'src/ts-declarations/global.ts')
const expoWebDirectories = ['expo-router', 'expo-asset'].map(packageDirectory)
const relativeRequest = /^\.\.?\//
const expoCoreGlobalImport = /^\.\.?\/ts-declarations\/global$/

// SDK 58's browser entries need the same platform preference Expo Metro uses. Its
// TypeScript-facing exports also reference declaration placeholders from compiled JS.
function expoBrowserResolution(request: string, importer: string) {
  if (
    importer.startsWith(expoCoreDirectory + path.sep) &&
    expoCoreGlobalImport.test(request)
  )
    return expoCoreGlobal
  if (
    !expoWebDirectories.some((directory) => importer.startsWith(directory + path.sep)) ||
    !relativeRequest.test(request)
  )
    return undefined
  const target = path.resolve(path.dirname(importer), request.replace(/\.js$/, ''))
  return [target + '.web.js', target + '/index.web.js'].find(existsSync)
}

const expoBrowserVariant = {
  name: 'couture:expo-browser-variant',
  setup(build: Parameters<typeof reactNativeScreensWebVariant.setup>[0]) {
    build.onResolve({ filter: relativeRequest }, ({ path: request, importer }) => {
      const resolved = expoBrowserResolution(request, importer)
      return resolved ? { path: resolved } : undefined
    })
  },
}

const mswServiceWorkerScript = resolveFromMobile('msw/mockServiceWorker.js')

const isWatchMode = !process.argv.includes('run') && !process.argv.includes('--run')

export default defineConfig({
  plugins: [
    {
      name: 'couture:expo-browser-variant',
      enforce: 'pre',
      resolveId(request, importer) {
        return importer
          ? expoBrowserResolution(request, importer.split('?')[0]!)
          : undefined
      },
    },
    {
      // See expoLinearGradientWebView above. `expo-linear-gradient` is excluded from the
      // prebundle (optimizeDeps.exclude) so its own relative import reaches this hook.
      name: 'couture:expo-linear-gradient-web-view',
      enforce: 'pre',
      resolveId(id, importer) {
        return id === './NativeLinearGradient' &&
          importer?.startsWith(expoLinearGradientDirectory)
          ? expoLinearGradientWebView
          : undefined
      },
      // Its `.js` build output keeps JSX for babel-preset-expo's automatic runtime.
      async transform(code, id) {
        const file = id.split('?')[0]!
        if (!file.startsWith(expoLinearGradientDirectory) || !file.endsWith('.js')) return
        const result = await esbuildTransform(code, {
          loader: 'jsx',
          jsx: 'automatic',
          format: 'esm',
          sourcefile: file,
          sourcemap: true,
        })
        return { code: result.code, map: result.map }
      },
    },
    {
      name: 'couture:msw-service-worker',
      resolveId(id) {
        return id === '/mockServiceWorker.js' ? mswServiceWorkerScript : undefined
      },
    },
  ],
  esbuild: {
    jsx: 'automatic',
    loader: 'tsx',
    include: [/\.[jt]sx?$/, /node_modules\/expo-router\/.*\.js$/],
  },
  optimizeDeps: {
    // Vite discovers dependencies by crawling the entry document, so a bare
    // import that appears only inside a test file is found late. In browser
    // mode that triggers a re-optimization mid-run, which invalidates modules
    // other workers already loaded and fails them with "does not provide an
    // export named 'default'". That is the exact signature behind the
    // intermittent CI failure in `wardrobe-hub-screen.test.tsx`, and locally,
    // against a cold `node_modules/.vite`, naming `expo-router` here removed
    // ten such failures on its own.
    //
    // This list is deliberately short, and two kinds of package must NEVER
    // join it. `msw` makes esbuild fail outright ("The entry point msw cannot
    // be marked as external") because the resolve alias below swaps `msw/node`
    // for a browser shim. Native-only Expo modules (expo-web-browser,
    // expo-image-picker, expo-crypto) wedge the optimizer entirely: they pull
    // in `expo-modules-core`, which cannot be evaluated in a browser bundle at
    // all. That is why `src/lib/commerce.ts` imports `expo-web-browser`
    // lazily, and force-prebundling it reintroduces exactly the hazard the
    // lazy import exists to avoid.
    //
    // `posthog-react-native` was measured and left out: it neither wedged the
    // optimizer nor changed the cold-run failure count, so it is cost without
    // benefit.
    include: [
      '@testing-library/react',
      '@couture/testing/factories/community.factory',
      'expo-background-task',
      // vitest.expo-env.setup.ts installs Expo's web global from this entry. It pulls in
      // only the polyfill classes and the uuid helper, never a native module.
      'expo-modules-core/src/polyfill/dangerous-internal',
      'expo-localization',
      'expo-router',
      'expo-task-manager',
      'i18next',
      'react',
      'react-dom',
      'react-i18next',
      'react/jsx-dev-runtime',
      // The automatic runtime the expo-linear-gradient transform above imports.
      'react/jsx-runtime',
      'vitest-browser-react',
    ],
    // A run never trusts an earlier run's prebundle. Vite reuses a cached optimizer result whose
    // lockfile and config hashes match without crawling the test files again, so when that cache
    // lacks a dependency (a long-lived local cache, a run that crashed mid-optimize), the first
    // test importing it (axe-core, expo-media-library, the expo fonts) re-optimizes mid-run and
    // Vite reloads the browser: "Vite unexpectedly reloaded a test".
    // Forcing the optimizer makes every run crawl its own entries first, as a cold CI checkout
    // does; a full local run still takes 78 s with the rest of the cache warm. Watch mode keeps
    // the prebundle, where a reload only reruns the affected files.
    // Served file by file instead of prebundled, so the plugin above resolves its web view.
    exclude: ['expo-linear-gradient'],
    force: !isWatchMode,
    esbuildOptions: {
      loader: {
        '.js': 'jsx',
      },
      plugins: [expoBrowserVariant, reactNativeScreensWebVariant],
    },
  },
  resolve: {
    alias: [
      {
        find: /^expo-image$/,
        replacement: path.resolve(__dirname, './src/test-utils/mocks/expo-image.tsx'),
      },
      {
        find: /^expo-constants\/exponent-constants-web$/,
        replacement: expoConstantsWebModule,
      },
      {
        find: /^msw\/node$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/msw-node-browser-shim.js'
        ),
      },
      {
        find: /^react-native\/Libraries\/ReactNative\/AppContainer$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-libraries.js'
        ),
      },
      {
        find: /^react-native\/Libraries\/Utilities\/codegenNativeComponent$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-libraries.js'
        ),
      },
      {
        find: /^react-native\/Libraries\/Utilities\/codegenNativeCommands$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-libraries.js'
        ),
      },
      {
        // Expo LogBox reaches the native error reporter even in a browser dependency pass.
        find: /^react-native\/Libraries\/Core\/ExceptionsManager$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-exceptions-manager.js'
        ),
      },
      {
        // @expo/log-box (SDK 55) requires it; see the stub's header.
        find: /^react-native\/Libraries\/Core\/Devtools\/getDevServer$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-dev-server.js'
        ),
      },
      {
        // Only `app/_layout.tsx` imports it, as a side effect; see the stub's header.
        find: /^react-native-reanimated$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-reanimated.js'
        ),
      },
      {
        find: /^react-native-svg$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-svg.jsx'
        ),
      },
      {
        // Story 5.2: the RevenueCat SDK's native module is absent under vitest
        // exactly as it is under Expo Go, so every import lands on the mock.
        find: /^react-native-purchases$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-purchases.ts'
        ),
      },
      {
        find: /^react-native-safe-area-context$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-safe-area-context.jsx'
        ),
      },
      {
        find: /^react-native$/,
        replacement: path.resolve(
          __dirname,
          './src/test-utils/mocks/react-native-proxy.js'
        ),
      },
      {
        find: /^react$/,
        // One React for the app, the renderer and the testing libraries; see
        // src/lib/react-single-instance.spec.tsx.
        replacement: packageDirectory('react'),
      },
      {
        find: /^react-dom$/,
        replacement: packageDirectory('react-dom'),
      },
      {
        find: /^@couture\/api-client\/contracts\/http$/,
        replacement: path.resolve(
          __dirname,
          '../../packages/api-client/src/contracts/http/index.ts'
        ),
      },
      {
        find: /^@couture\/api-client\/contracts\/http\/(.*)$/,
        replacement: path.resolve(
          __dirname,
          '../../packages/api-client/src/contracts/http/$1.ts'
        ),
      },
      {
        find: /^@couture\/api-client\/testing\/(.*)$/,
        replacement: path.resolve(
          __dirname,
          '../../packages/api-client/src/testing/$1.ts'
        ),
      },
      {
        find: /^@couture\/api-client$/,
        replacement: path.resolve(__dirname, '../../packages/api-client/src/index.ts'),
      },
      {
        find: /^@couture\/utils\/testing\/(.*)$/,
        replacement: path.resolve(__dirname, '../../packages/utils/src/testing/$1.ts'),
      },
      {
        find: /^@couture\/utils$/,
        replacement: path.resolve(__dirname, '../../packages/utils/src/index.ts'),
      },
      {
        find: '@',
        replacement: path.resolve(__dirname, './'),
      },
    ],
  },
  define: {
    __DEV__: JSON.stringify(true),
    'process.env': {},
    __VITEST_WATCH__: JSON.stringify(isWatchMode),
  },
  test: {
    server: {
      deps: {
        inline: [/expo-router/],
      },
    },
    browser: {
      enabled: true,
      instances: [{ browser: 'chromium' }],
      // Each userEvent action gets its own 10 s bound. Without one, Vitest gives an action only
      // what is left of the test timeout, so a starved host reports "Timeout 1ms exceeded" on
      // whichever click comes last instead of naming a stuck action (TEA sign-off F-6).
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call
      provider: playwright({ actionTimeout: 10_000 }),
      headless: !isWatchMode,
    },
    setupFiles: ['./vitest.expo-env.setup.ts', './vitest.setup.ts'],
    include: ['components/**/*.{test,spec}.{ts,tsx}', 'src/**/*.{test,spec}.{ts,tsx}'],
    restoreMocks: true,
    clearMocks: true,
    coverage: {
      reporter: ['text', 'json-summary', 'lcov'],
      // Ratchet: set just under the measured value so a real regression
      // fails the run. Raise these as coverage improves; never lower them
      // to make a red build green.
      thresholds: { statements: 92, branches: 87, functions: 93, lines: 94 },
      include: ['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'src/**/*.{ts,tsx}'],
      exclude: [
        // Expo Router navigation shells: Stack/Tabs declarations plus font and
        // splash-screen bootstrapping. There is no branch a unit test can
        // assert; the Maestro flows exercise the real navigation graph.
        'app/**/_layout.tsx',
        'app/+html.tsx',
        // MSW handlers and native-module mocks: test scaffolding.
        'src/test-utils/**',
      ],
    },
  },
})
