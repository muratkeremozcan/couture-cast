// The commands behind the `phone` fixture, one set per platform. Each command that changes the phone
// first adds the step that undoes it, on its own, so one failed step never holds back another.
// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen

/**
 * @typedef {{ latitude: number, longitude: number }} Position
 * @typedef {(() => unknown)[]} Undo the steps that put the phone back, last one first
 */

const CHROME = 'com.android.chrome'
/** Chrome reads its switches here when it is the debug app. */
const CHROME_SWITCHES = '/data/local/tmp/chrome-command-line'

const PLAY_LOCATION =
  'com.google.android.gms/com.google.android.location.internal.GoogleLocationManagerService'

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * @param {(...args: string[]) => Promise<string>} adb
 * @param {Undo} undo
 * @param {{ app?: string, clearTimeoutMs?: number, clearIntervalMs?: number, touchTimeoutMs?: number, googleTimeoutMs?: number, pause?: (ms: number) => Promise<void>, now?: () => number }} [options] `app` is the bundle ID of the app under test
 */
export function androidPhone(
  adb,
  undo,
  {
    app = '',
    clearTimeoutMs = 5_000,
    clearIntervalMs = 100,
    touchTimeoutMs = 15_000,
    googleTimeoutMs = 60_000,
    pause = delay,
    now = Date.now,
  } = {}
) {
  const shell = (command) => adb('shell', command)
  const scan = () =>
    shell(
      'content call --uri content://media --method scan_volume --arg external_primary'
    )
  const known = async (name) => {
    const rows = await shell(
      `content query --uri content://media/external/images/media --projection _id --where "_display_name='${name}'"`
    )
    return rows.includes('_id=')
  }
  /** Android's stand-ins for these two answer the app only when both are there. */
  const providers = ['gps', 'network']
  const provider = (command, name, value = '') =>
    shell(`cmd location providers ${command} ${name} ${value}`.trim())
  const locationOff = () => shell('cmd location set-location-enabled false')
  const locationOn = () => shell('cmd location set-location-enabled true')
  const hasMockLocation = async () =>
    /last location=.* mock\]/.test(await shell('dumpsys location'))
  /** Reads the phone until the answer is yes or the time is up. Returns the last answer. */
  const until = async (answer, timeoutMs = clearTimeoutMs) => {
    const deadline = now() + timeoutMs
    while (!(await answer())) {
      if (now() >= deadline) return false
      await pause(clearIntervalMs)
    }
    return true
  }
  const googleLocation = () => shell(`dumpsys activity service ${PLAY_LOCATION}`)
  /** On a slow phone Android restarts Google Play services, which then hears of no position. */
  const googleReady = async () => {
    const google = await shell('pm list packages com.google.android.gms')
    if (!google.includes(':')) return
    const listens = async () =>
      /enabled providers=\[[^\]]*\bgps\b/.test(await googleLocation())
    if (!(await until(listens, googleTimeoutMs)))
      throw new Error('google_location_not_ready')
  }
  /**
   * Google Play services warns once a day that location is off, in a window over every app. Its state
   * says when it did so last. Before it is ready it has no `backoff` and does not warn.
   */
  const warningDue = async () => {
    const state = await googleLocation()
    const ms = (name) => Number(state.match(`lowd ${name} ms: (\\d+)`)?.[1] ?? 0)
    const backoff = ms('backoff duration')
    if (!backoff) return false
    return ms('displayed time') + backoff <= Number(await shell('date +%s')) * 1000
  }
  const warningOpen = async () =>
    /mCurrentFocus=.*LocationOffWarningActivity/.test(await shell('dumpsys window'))
  /**
   * Whether the window with the focus belongs to another app and has an area that takes touches, with
   * the keyboard gone.
   */
  const otherWindowTakesTouches = async () => {
    const input = await shell(
      'dumpsys input | grep -E "^ +(displayId=0|[0-9]+:.* touchableRegion=)" || true'
    )
    const name = input.match(/displayId=0, name='([0-9a-f]+ [^']+)'/)?.[1]
    if (!name || name.includes(` ${app}/`)) return false
    const keyboard = input.match(/: name=[0-9a-f]+ InputMethod, .*/)?.[0]
    if (keyboard && !keyboard.includes('NOT_VISIBLE')) return false
    return new RegExp(`: name=${escaped(name)}, .*touchableRegion=\\[`).test(input)
  }
  /** Turning location off clears the cached mock position asynchronously in LocationManagerService. */
  const clearLocation = async () => {
    const due = await warningDue()
    await locationOff()
    await until(async () => !(await hasMockLocation()))
    if (!due) return
    // The warning opens a moment after the switch. Left alone, it would cover a later step.
    if (!(await until(warningOpen))) return
    await shell('input keyevent BACK')
    if (!(await until(async () => !(await warningOpen()))))
      throw new Error('location_warning_not_closed')
  }
  /** @type {Position | undefined} */
  let position
  const report = (name) =>
    provider(
      'set-test-provider-location',
      name,
      `--location ${position.latitude},${position.longitude} --accuracy 100`
    )
  return {
    /** @param {Position} next */
    async setLocation(next) {
      await googleReady()
      if (position) {
        // Google Play services keeps the last position until location goes off.
        await clearLocation()
        await locationOn()
      } else {
        undo.push(async () => {
          if (await hasMockLocation()) throw new Error('position_not_removed')
        })
        undo.push(locationOn)
        undo.push(clearLocation)
        undo.push(() =>
          shell('appops set com.android.shell android:mock_location default')
        )
        await shell('appops set com.android.shell android:mock_location allow')
      }
      position = next
      for (const name of providers) {
        undo.push(() => provider('remove-test-provider', name))
        await provider('add-test-provider', name)
        await provider('set-test-provider-enabled', name, 'true')
        await report(name)
      }
    },
    /** A phone with a GPS reports its position again and again, and a mock one only when asked. */
    async reportLocation() {
      if (position) for (const name of providers) await report(name)
    },
    async allowLocationInSettings() {
      throw new Error('Android asks again after a refusal: use answerPermission()')
    },
    /**
     * @param {string} file on this computer
     * @param {string} name in the library
     * @param {Date} taken
     */
    async addPhoto(file, name, taken) {
      const path = `/sdcard/Pictures/${name}`
      undo.push(async () => {
        if (await known(name)) throw new Error('photo_not_removed')
      })
      undo.push(scan)
      undo.push(() => shell(`rm -f ${path}`))
      await adb('push', file, path)
      await shell(`touch -d @${taken.getTime() / 1000} ${path}`)
      await scan()
      if (!(await known(name))) throw new Error('photo_not_in_library')
      // The phone writes the time in its own zone. Some versions of the picker add the seconds.
      const shown = await shell(`date -r ${path} '+%b %-d, %Y|%-I:%M|%p'`)
      const [day = '', time = '', half = ''] = shown.split('|')
      return new RegExp(
        `^Photo taken on ${escaped(day)},? ${escaped(time)}(?::\\d{2})?\\s${half}$`
      )
    },
    async readyBrowser() {
      // A running browser has read its switches already.
      const stop = () => shell(`am force-stop ${CHROME}`)
      undo.push(stop)
      undo.push(() => shell(`rm -f ${CHROME_SWITCHES}`))
      undo.push(() => shell('am clear-debug-app'))
      await shell(`echo 'chrome --disable-fre --no-first-run' > ${CHROME_SWITCHES}`)
      await shell(`am set-debug-app --persistent ${CHROME}`)
      await stop()
    },
    /**
     * Until a new window has drawn its first frame, a tap goes to the app below without an error. A
     * window that opens while the keyboard closes sits higher first, and moves down once the keyboard
     * is gone. Read its elements after this wait: a place read before is the wrong one.
     */
    async waitForTouch() {
      if (!(await until(otherWindowTakesTouches, touchTimeoutMs)))
        throw new Error('other_screen_takes_no_touches')
    },
    /**
     * Goes Home and back, which keeps what is on the screen. Android shows a keyboard it was asked for
     * and never got when the window has the focus again.
     */
    async returnToApp() {
      const inFront = async () =>
        new RegExp(`mCurrentFocus=.* ${escaped(app)}/`).test(
          await shell('dumpsys window')
        )
      await shell('input keyevent KEYCODE_HOME')
      if (!(await until(async () => !(await inFront())))) throw new Error('app_not_left')
      // As a tap on its icon does, so the running app comes back.
      await shell(
        `monkey -p ${app} -c android.intent.category.LAUNCHER --pct-syskeys 0 1`
      )
      if (!(await until(inFront))) throw new Error('app_not_back_in_front')
    },
    /** @param {string} permission such as `android.permission.CAMERA` */
    async hasPermission(permission) {
      const dump = await shell(`dumpsys package ${app}`)
      return dump.includes(` ${permission}: granted=true`)
    },
    async keyboardTop() {
      const frame = /type=ime frame=\[\d+,(\d+)\]\[\d+,\d+\][^\n]* visible=true/.exec(
        await shell('dumpsys window')
      )
      return frame ? Number(frame[1]) : undefined
    },
  }
}

/**
 * @param {(...args: string[]) => Promise<unknown>} simctl
 * @param {{ id: string, setGeolocation: (position: Position | null) => Promise<void> }} device
 * @param {Undo} undo
 */
export function iosPhone(simctl, device, undo) {
  return {
    /** @param {Position} position */
    async setLocation(position) {
      undo.push(() => device.setGeolocation(null))
      await device.setGeolocation(position)
    },
    /** @param {string} bundleId */
    async allowLocationInSettings(bundleId) {
      undo.push(() => simctl('privacy', device.id, 'reset', 'location', bundleId))
      await simctl('privacy', device.id, 'grant', 'location', bundleId)
    },
    /**
     * `simctl` can add a picture and cannot remove one, so it stays until the simulator is deleted
     * after the run. Its minute is its own, so a later test never takes it for another picture.
     * @param {string} file on this computer
     * @param {string} _name
     * @param {Date} taken
     */
    async addPhoto(file, _name, taken) {
      await simctl('addmedia', device.id, file)
      const part = (options) => escaped(taken.toLocaleString('en-US', options))
      const time = part({ timeStyle: 'short' }).replace(/\s/, '\\s')
      // The picker writes August 8 as "August 08" and leaves out the current year.
      return new RegExp(
        `^Photo, ${part({ month: 'long' })} 0?${taken.getDate()},(?: ${taken.getFullYear()},)? ${time}$`
      )
    },
    // The simulator types through a hardware keyboard, so nothing asks for this.
    returnToApp: () => Promise.resolve(),
    // The simulator keeps its position.
    reportLocation: () => Promise.resolve(),
    // Safari shows no welcome.
    readyBrowser: () => Promise.resolve(),
    waitForTouch: () => Promise.resolve(),
    keyboardTop: () => Promise.resolve(undefined),
  }
}

const MINUTE_MS = 60_000
/** The minutes of a year. */
const MINUTES = 525_600

/** A minute of the past year, picked at random, so that no two pictures share a name. */
export const uniqueMinute = (now = Date.now(), random = Math.random()) =>
  new Date((Math.floor(now / MINUTE_MS) - 1 - Math.floor(random * MINUTES)) * MINUTE_MS)
