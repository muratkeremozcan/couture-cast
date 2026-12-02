// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC2 (spec-6-15 D4 `expo/fetch` global; T6 in backlog-coord/6.15c-test-plan.md): on
// SDK 56 the global fetch is `expo/fetch`, whose multipart encoder reads each file part through
// `bytes()` and throws "Unsupported FormDataPart implementation" on a React Native `{ uri }` part.
// The native picker branch (an asset with no web `file`) must append a part the encoder can read.
// The part goes through Expo's own FormData patch and encoder, from the installed `expo` package,
// so a change in either shows here rather than on a device.
import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flatLayStrings } from '@couture/utils'
import type { FlatLayCapture } from '@couture/api-client'
import {
  convertFormDataAsync,
  installFormDataPatch,
} from '@/src/test-utils/expo-winter-fetch'
import { MobileFlatLayPicker } from './flat-lay-capture'

const PICKED_URI = 'file:///data/user/0/app/cache/ImagePicker/picked.jpg'
const PICKED_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0x03, 0xd9])

const picker = vi.hoisted(() => ({ launchImageLibraryAsync: vi.fn() }))
vi.mock('expo-image-picker', () => picker)
// The expo-file-system File the native branch builds: name and type from the path, and the
// picked bytes through `bytes()`, as the native module provides them.
vi.mock('expo-file-system', () => ({
  File: class {
    uri: string
    name: string
    type = 'image/jpeg'
    constructor(uri: string) {
      this.uri = uri
      this.name = uri.split('/').at(-1) ?? ''
    }
    bytes() {
      return Promise.resolve(PICKED_BYTES)
    }
  },
}))
vi.mock('@/src/lib/garment-capture-image', () => ({ releaseImagePickerCopy: vi.fn() }))

/** React Native's FormData as the app sees it on a device: `_parts`, patched by Expo's runtime. */
class NativeFormData {
  _parts: [string, unknown][] = []
}
installFormDataPatch(NativeFormData as unknown as typeof FormData)

const realFormData = globalThis.FormData
const decode = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

function fakeCapture() {
  const review = vi.fn((_ticket: unknown, _body: FormData) => Promise.resolve())
  return {
    review,
    capture: {
      open: vi.fn(() => 'ticket'),
      isActive: vi.fn(() => true),
      cancelPick: vi.fn(),
      review,
    } as unknown as FlatLayCapture,
  }
}

describe('flat-lay native upload body (expo/fetch multipart)', () => {
  beforeEach(() => {
    globalThis.FormData = NativeFormData as unknown as typeof FormData
    picker.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: PICKED_URI, fileSize: PICKED_BYTES.length, width: 10, height: 10 }],
    })
  })
  afterEach(() => {
    globalThis.FormData = realFormData
    vi.clearAllMocks()
  })

  it('appends a part expo/fetch encodes with the picked bytes, name and type', async () => {
    const { capture, review } = fakeCapture()
    render(<MobileFlatLayPicker capture={capture} onOpen={() => undefined} />)
    fireEvent.click(screen.getByText(flatLayStrings('en').choose))
    await waitFor(() => expect(review).toHaveBeenCalledOnce())

    const body = review.mock.calls[0]?.[1] as FormData
    const { body: encoded, boundary } = await convertFormDataAsync(body, 'TEST-BOUNDARY')
    expect(boundary).toBe('TEST-BOUNDARY')
    const text = decode(encoded)
    expect(text).toContain(
      'content-disposition: form-data; name="photo"; filename="picked.jpg"'
    )
    expect(text).toContain('content-type: image/jpeg')
    expect(text).toContain(decode(PICKED_BYTES))
    expect(text.endsWith('--TEST-BOUNDARY--\r\n')).toBe(true)
  })

  it('the SDK 55 React Native { uri } part is refused by the SDK 56 encoder', async () => {
    const body = new NativeFormData() as unknown as FormData
    body.append('photo', {
      uri: PICKED_URI,
      name: 'photo.jpg',
      type: 'image/jpeg',
    } as never)
    await expect(convertFormDataAsync(body, 'TEST-BOUNDARY')).rejects.toThrow(
      'Unsupported FormDataPart implementation'
    )
  })
})
