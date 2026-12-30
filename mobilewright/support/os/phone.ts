// What a test changes on the phone itself, outside the app: its position, its photo library and
// its browser. Each change is undone when the test ends.
// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { rmSync, statSync, writeFileSync } from 'node:fs'
import type { Device } from '@mobilewright/core'
import { test as base } from '@mobilewright/test'
import { attemptAll } from '../attempts.mjs'

export interface Position {
  latitude: number
  longitude: number
}

export interface Phone {
  /**
   * Puts the phone at a position until the test ends. On Android this replaces Mobilewright's own
   * `setGeolocation()`, which moves the GPS alone. The app asks for its position at low accuracy,
   * and Android never uses the GPS for that.
   */
  setLocation: (position: Position) => Promise<void>
  /**
   * Allows the app to read the position, as a member does in Settings. For iOS only, which asks a
   * member once and never again. The app sees it at its next start.
   */
  allowLocationInSettings: (bundleId: string) => void
  /** Saves a PNG in the photo library. Returns the name the system picker gives it. */
  addPhoto: (png: Buffer) => RegExp
  /** Lets the in-app browser open its page at once, without the browser's own welcome. */
  readyBrowser: () => void
}

const CHROME = 'com.android.chrome'
/** Chrome reads its switches here when it is the debug app. */
const CHROME_SWITCHES = '/data/local/tmp/chrome-command-line'

/** The limit `support/device.mjs` gives its own device commands. */
const COMMAND_MS = 120_000

const run = (command: string, args: string[]) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    timeout: COMMAND_MS,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function androidPhone(serial: string, undo: (() => unknown)[]) {
  const shell = (command: string) => run('adb', ['-s', serial, 'shell', command])
  const scan = () =>
    shell(
      'content call --uri content://media --method scan_volume --arg external_primary'
    )
  const known = (name: string) =>
    shell(
      `content query --uri content://media/external/images/media --projection _id --where "_display_name='${name}'"`
    ).includes('_id=')
  /** Android's stand-ins for these two answer the app only when both are there. */
  const providers = ['gps', 'network']
  return {
    setLocation({ latitude, longitude }: Position) {
      undo.push(() => {
        for (const name of providers)
          shell(`cmd location providers remove-test-provider ${name}`)
        shell('appops set com.android.shell android:mock_location default')
        // Off and on again, or the next test gets this position. Google Play services keeps it.
        shell('cmd location set-location-enabled false')
        shell('cmd location set-location-enabled true')
        if (/last location=.* mock\]/.test(shell('dumpsys location')))
          throw new Error('position_not_removed')
      })
      shell('appops set com.android.shell android:mock_location allow')
      for (const name of providers) {
        const provider = (command: string, value = '') =>
          shell(`cmd location providers ${command} ${name} ${value}`)
        provider('add-test-provider')
        provider('set-test-provider-enabled', 'true')
        provider(
          'set-test-provider-location',
          `--location ${latitude},${longitude} --accuracy 100`
        )
      }
      return Promise.resolve()
    },
    allowLocationInSettings() {
      throw new Error('Android asks again after a refusal: use answerPermission()')
    },
    addPhoto(file: string, name: string) {
      const path = `/sdcard/Pictures/${name}`
      undo.push(() => {
        shell(`rm -f ${path}`)
        scan()
        if (known(name)) throw new Error('photo_not_removed')
      })
      run('adb', ['-s', serial, 'push', file, path])
      scan()
      if (!known(name)) throw new Error('photo_not_in_library')
      // The picker names a picture by the minute it was taken. Some versions add the seconds.
      const [day = '', time = '', half = ''] = shell(
        `date -r ${path} '+%b %-d, %Y|%-I:%M|%p'`
      ).split('|')
      return new RegExp(
        `^Photo taken on ${escaped(day)},? ${escaped(time)}(?::\\d{2})?\\s${half}$`
      )
    },
    readyBrowser() {
      undo.push(() => {
        shell(`am clear-debug-app && rm -f ${CHROME_SWITCHES}`)
        shell(`am force-stop ${CHROME}`)
      })
      shell(`echo 'chrome --disable-fre --no-first-run' > ${CHROME_SWITCHES}`)
      shell(`am set-debug-app --persistent ${CHROME}`)
      // A running browser has read its switches already.
      shell(`am force-stop ${CHROME}`)
    },
  }
}

function iosPhone(device: Device, undo: (() => unknown)[]) {
  return {
    async setLocation(position: Position) {
      undo.push(() => device.setGeolocation(null))
      await device.setGeolocation(position)
    },
    allowLocationInSettings(bundleId: string) {
      run('xcrun', ['simctl', 'privacy', device.id, 'grant', 'location', bundleId])
    },
    addPhoto(file: string) {
      // The simulator is deleted after the run, and its library with it.
      run('xcrun', ['simctl', 'addmedia', device.id, file])
      // The picker names a picture by the minute it was made, and leaves out the current year.
      const made = statSync(file).mtime
      const part = (options: Intl.DateTimeFormatOptions) =>
        escaped(made.toLocaleString('en-US', options))
      const day = part({ month: 'long', day: '2-digit' })
      const time = part({ timeStyle: 'short' }).replace(/\s/, '\\s')
      return new RegExp(`^Photo, ${day},(?: ${made.getFullYear()},)? ${time}$`)
    },
    // Safari shows no welcome.
    readyBrowser: () => undefined,
  }
}

export const test = base.extend<{ phone: Phone }>({
  phone: async ({ device, platform }, use, testInfo) => {
    const target = process.env.MW_TARGET ?? ''
    const undo: (() => unknown)[] = []
    const system =
      platform === 'ios' ? iosPhone(device, undo) : androidPhone(target, undo)

    await use({
      setLocation: (position) => system.setLocation(position),
      allowLocationInSettings: (bundleId) => system.allowLocationInSettings(bundleId),
      addPhoto(png) {
        const name = `cc-known-${randomUUID()}.png`
        const file = testInfo.outputPath(name)
        writeFileSync(file, png)
        try {
          return system.addPhoto(file, name)
        } finally {
          rmSync(file)
        }
      },
      readyBrowser: () => system.readyBrowser(),
    })

    const errors = await attemptAll(undo.reverse())
    if (errors.length)
      throw new Error(
        `phone_not_restored: ${errors.map((error) => error.message).join('; ')}`
      )
  },
})
