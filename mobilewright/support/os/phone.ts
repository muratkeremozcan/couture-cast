// What a test changes on the phone itself, outside the app: its position, its photo library and
// its browser. Each change is undone when the test ends.
// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import { randomUUID } from 'node:crypto'
import { rmSync, utimesSync, writeFileSync } from 'node:fs'
import { test as base } from '@mobilewright/test'
import { attemptAll } from '../attempts.mjs'
import { command } from './command.mjs'
import { androidPhone, iosPhone, uniqueMinute, type Position } from './phones.mjs'

export interface Phone {
  /**
   * Puts the phone at a position until the test ends. On Android this replaces Mobilewright's own
   * `setGeolocation()`, which moves the GPS alone. The app asks for its position at low accuracy,
   * and Android never uses the GPS for that.
   */
  setLocation: (position: Position) => Promise<void>
  /**
   * Reports the position of `setLocation` once more. On a slow phone Android restarts Google Play
   * services, and a position reported in that moment is lost.
   */
  reportLocation: () => Promise<void>
  /**
   * Allows the app to read the position, as a member does in Settings. For iOS only, which asks a
   * member once and never again. The app sees it at its next start.
   */
  allowLocationInSettings: (bundleId: string) => Promise<void>
  /** Saves a PNG in the photo library. Returns the name the system picker gives it. */
  addPhoto: (png: Buffer) => Promise<RegExp>
  /** Lets the in-app browser open its page at once, without the browser's own welcome. */
  readyBrowser: () => Promise<void>
  /** Goes to the phone's home screen and back to the app, which keeps what it shows. */
  returnToApp: () => Promise<void>
  /**
   * Whether the app holds an Android permission now. A screen of the app can move on after a
   * refusal, so ask the phone. For Android only.
   */
  hasPermission: (permission: string) => Promise<boolean>
  /**
   * Waits until a screen that another app has opened over this one takes touches and stands still. The
   * helpers in `system-screens.ts` wait before they read what they tap. iOS needs no wait.
   */
  waitForTouch: () => Promise<void>
  /**
   * Where the open software keyboard starts, in the element tree's own pixels. Undefined while it is
   * closed, and always on iOS, where the simulator types through a hardware keyboard.
   */
  keyboardTop: () => Promise<number | undefined>
}

export const test = base.extend<{ phone: Phone }>({
  phone: async ({ device, platform, bundleId }, use, testInfo) => {
    const undo: (() => unknown)[] = []
    const system =
      platform === 'ios'
        ? iosPhone(command('xcrun', 'simctl'), device, undo)
        : androidPhone(command('adb', '-s', process.env.MW_TARGET ?? ''), undo, {
            app: bundleId,
          })

    await use({
      setLocation: (position) => system.setLocation(position),
      reportLocation: () => system.reportLocation(),
      allowLocationInSettings: (bundleId) => system.allowLocationInSettings(bundleId),
      async addPhoto(png) {
        const name = `cc-known-${randomUUID()}.png`
        const file = testInfo.outputPath(name)
        const taken = uniqueMinute()
        writeFileSync(file, png)
        utimesSync(file, taken, taken)
        try {
          return await system.addPhoto(file, name, taken)
        } finally {
          rmSync(file)
        }
      },
      readyBrowser: () => system.readyBrowser(),
      returnToApp: () => system.returnToApp(),
      hasPermission: async (permission) => {
        if (!('hasPermission' in system))
          throw new Error('permission_read_is_android_only')
        return system.hasPermission(permission)
      },
      waitForTouch: () => system.waitForTouch(),
      keyboardTop: () => system.keyboardTop(),
    })

    const errors = await attemptAll(undo.toReversed())
    if (errors.length)
      throw new Error(
        `phone_not_restored: ${errors.map((error) => error.message).join('; ')}`
      )
  },
  // `phone` comes first here, so it is undone after `screen` has taken the picture and the element
  // tree of a failure. Undone before, the phone's own reaction would be in the picture.
  screen: async ({ phone: _phone, screen }, use) => {
    await use(screen)
  },
})
