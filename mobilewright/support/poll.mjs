import { recurse } from '@seontechnologies/playwright-utils/recurse'

/**
 * The library's `recurse`, for code that runs outside a test too. When the command itself fails,
 * `recurse` says only on which try. This throws the command's own error, so a report names the cause.
 * @type {typeof recurse}
 */
export const poll = (command, predicate, options) =>
  recurse(command, predicate, { log: false, ...options }).catch((error) => {
    throw error.originalError ?? error
  })
