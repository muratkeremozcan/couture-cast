import { test as base } from '@playwright/test'
import { openBackend } from '../support/local-backend.mjs'

export type Backend = ReturnType<typeof openBackend>

/** The backend `run.mjs` started once for the whole run. */
export const test = base.extend<object, { backend: Backend }>({
  backend: [
    async ({}, use) => {
      const directory = process.env.CC68_HARNESS_DIR
      if (!directory) throw new Error('Start the specs with run.mjs')
      await use(openBackend(directory))
    },
    { scope: 'worker' },
  ],
})
