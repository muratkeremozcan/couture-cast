// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 4: an Android capture's screenshot is `adb exec-out screencap -p`
// stdout. A failed, killed or timed-out screencap, or one that printed anything but a PNG, wrote
// whatever came back beside a passing capture JSON. The bytes are written only when the call
// succeeded and they are a whole PNG: the signature, then an IHDR chunk with a nonzero size.
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Why `bytes` is not a PNG image, or undefined when it is one. */
export function pngProblem(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33) return 'too_short'
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) return 'no_png_signature'
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR')
    return 'no_ihdr'
  if (bytes.readUInt32BE(16) === 0 || bytes.readUInt32BE(20) === 0) return 'empty_image'
  return undefined
}

/** The PNG bytes of a finished screencap spawnSync result; any other ending throws. */
export function screencapPng(result, name) {
  const how =
    result?.error?.code ??
    result?.signal ??
    (result?.status === 0 ? pngProblem(result.stdout) : `exit_${result?.status}`)
  if (how) throw new Error(`live_font_screencap_failed:${name}:${how}`)
  return result.stdout
}
