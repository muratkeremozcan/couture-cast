module.exports = {
  overrides: [
    {
      files: ['**/*.ts'],
      parserOptions: { project: [require.resolve('./tsconfig.json')] },
    },
  ],
}
