import { allowsTestOnlySecrets } from './runtime-environment'

/** Whether the made-up import source is on. Production and preview can never turn it on. */
export function closetImportFixtureOpen() {
  return process.env.CLOSET_IMPORT_FIXTURE === 'true' && allowsTestOnlySecrets()
}
