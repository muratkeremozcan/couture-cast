import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '../..')

export default defineConfig({
  resolve: {
    alias: [
      // Exact matches only. Vitest 5 applies a string alias to every subpath as well, so
      // `@couture/api-client/testing/...` would become `.../src/index.ts/testing/...`;
      // subpaths keep resolving through each package's exports map.
      //
      // HTTP consumers import the mobile community adapter, whose native picker
      // capability is outside this Node protocol runner. Resolve before Vite
      // transforms React Native's Flow entrypoint; a runtime mock is too late.
      {
        find: /^react-native$/,
        replacement: path.resolve(
          projectRoot,
          'pact/http/consumer/react-native-platform.ts'
        ),
      },
      {
        find: /^@couture\/api-client\/contracts\/http$/,
        replacement: path.resolve(
          projectRoot,
          'packages/api-client/src/contracts/http/index.ts'
        ),
      },
      {
        find: /^@couture\/api-client$/,
        replacement: path.resolve(projectRoot, 'packages/api-client/src/index.ts'),
      },
    ],
  },
  test: {
    environment: 'node',
    include: ['pact/http/consumer/**/*.pacttest.ts', 'pact/http/consumer/**/*.spec.ts'],
    globals: true,
    testTimeout: 30000,
    fileParallelism: false,
    pool: 'forks',
    // @ts-expect-error -- Vitest 4 InlineConfig types omit poolOptions singleFork
    poolOptions: { forks: { singleFork: true } },
    // No retry (Story CC-8.7 AC2). The cross-test "request was expected but not received"
    // flake was two mock servers sharing a port in one process; each interaction now gets
    // its own never-reused port from `consumer/support/distinct-port.ts`.
  },
})
