// Without the `await`, a `finally` runs before the work it cleans up after has ended.
const RETURN_AWAIT = ['error', 'error-handling-correctness-only']

module.exports = {
  overrides: [
    {
      files: ['**/*.ts'],
      parserOptions: { project: [require.resolve('./tsconfig.json')] },
      rules: { '@typescript-eslint/return-await': RETURN_AWAIT },
    },
    {
      // These modules drive the phone too. A call that nobody waits for overlaps the next one, and
      // its failure is lost. The repository's other `.mjs` files are linted without types.
      files: ['**/*.mjs'],
      parserOptions: { project: [require.resolve('./tsconfig.eslint.json')] },
      rules: {
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/no-misused-promises': 'error',
        '@typescript-eslint/return-await': RETURN_AWAIT,
      },
    },
    {
      files: ['**/*.test.mjs'],
      rules: {
        // Node's runner waits for a test that is registered at the top of a file.
        '@typescript-eslint/no-floating-promises': [
          'error',
          {
            allowForKnownSafeCalls: ['test', 'it', 'describe'].map((name) => ({
              from: 'package',
              package: 'node:test',
              name,
            })),
          },
        ],
      },
    },
  ],
}
