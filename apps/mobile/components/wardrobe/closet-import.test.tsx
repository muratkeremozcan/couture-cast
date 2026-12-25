// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
import React from 'react'
import { userEvent } from 'vitest/browser'
import type * as ReactNativeModule from 'react-native'
import type { ImagePickerResult } from 'expo-image-picker'
import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import {
  closetImportConfirmInputSchema,
  closetImportReviewResponseSchema,
  type ClosetImportResult,
  type ClosetImportReview,
  type ClosetImportSelection,
} from '@couture/api-client/contracts/http'
import { server } from '@/src/test-utils/msw/server'
import {
  setMobileAccessTokenResolver,
  setMobileApplicationUserId,
} from '@/src/lib/mobile-auth'
import { MobileGarmentCaptureModal } from './garment-capture-modal'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const labels: Record<string, string> = {
        'wardrobe.tagging.options.category.top': 'Top',
        'wardrobe.tagging.options.category.outerwear': 'Outerwear',
        'wardrobe.detail.done': 'Done',
        'wardrobe.detail.cancel': 'Cancel',
      }
      return labels[key] ?? key
    },
    i18n: { language: 'en-US' },
  }),
}))

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactNativeModule>()
  return {
    ...actual,
    Modal: ({ children, visible }: { children: React.ReactNode; visible: boolean }) =>
      visible ? children : null,
  }
})

const imagePicker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}))

vi.mock('expo-image-picker', () => imagePicker)

const imageManipulator = vi.hoisted(() => ({ manipulateAsync: vi.fn() }))

vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: imageManipulator.manipulateAsync,
  SaveFormat: { PNG: 'png', JPEG: 'jpeg' },
}))

const fileSystem = vi.hoisted(() => {
  // Mutable so a test can hand back a file that busts the 10 MiB ceiling.
  const state = { bytes: new Uint8Array([1, 2, 3, 4]) }
  const files = new Map<string, Uint8Array>()
  class MockFile {
    uri: string
    constructor(uri: string, name?: string) {
      this.uri = name ? `${uri}${name}` : uri
    }
    bytes() {
      return Promise.resolve(files.get(this.uri) ?? state.bytes)
    }
    get exists() {
      return files.has(this.uri)
    }
    write(bytes: Uint8Array) {
      files.set(this.uri, Uint8Array.from(bytes))
    }
    delete() {
      files.delete(this.uri)
    }
    static downloadFileAsync = vi.fn((sourceUri: string, target: MockFile) =>
      Promise.resolve(target)
    )
  }
  return { File: MockFile, Paths: { cache: 'file:///cache/' }, files, state }
})

vi.mock('expo-file-system', () => ({
  File: fileSystem.File,
  Paths: fileSystem.Paths,
}))

vi.mock('expo-crypto', () => ({
  digest: vi.fn().mockResolvedValue(new Uint8Array(32).buffer),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  randomUUID: vi.fn(() => 'idem-key-1'),
}))

const instant = '2026-12-24T14:00:00.000Z'
const image = 'UklGRh4AAABXRUJQVlA4TBEAAAAvA8AAAAfQn7JWqv+BiOh/AAA='
const garment = (id: string) => ({
  id,
  status: 'ready' as const,
  category: 'top' as const,
  material: null,
  comfortRange: null,
  tagsConfirmedAt: instant,
  fileSizeBytes: 42,
  mimeType: 'image/webp' as const,
  retentionStatus: 'active' as const,
  createdAt: instant,
  committedAt: instant,
  imageAccess: null,
})
const piece = (id: string, label: string) => ({
  id,
  token: `synthetic-token-${label}`,
  label,
  brand: null,
  colorFamily: null,
  tags: { category: 'top' as const },
  preview: image,
  possibleMatches: [],
})
const shirt = {
  ...piece('a5e5d098-ca6a-4222-a01e-171824992f38', 'Shirt'),
  brand: 'Sample Brand',
  colorFamily: 'blue' as const,
}
const jeans = {
  ...piece('aa72d0a9-bad6-47a4-aa99-5be296e3e0f2', 'Jeans'),
  tags: { category: 'bottom' as const },
}
const coat = {
  ...piece('08c5bf9a-ad71-4cce-ae9e-2fb79db59051', 'Coat'),
  possibleMatches: [garment('11ac09ab-0011-4d1a-bc3a-9595f07781cb')],
}
const scarf = {
  ...piece('98bb78fe-58b3-447b-83d4-84507fbab462', 'Scarf'),
  preview: null,
}
const draft = (candidates: ClosetImportReview['candidates']) =>
  closetImportReviewResponseSchema.parse({
    draftId: '5b1f3f1c-6d58-4a7e-9a3c-0c8f1c8e2b11',
    sourceKind: 'receipt',
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    candidates,
  })
const saved = (id: string): ClosetImportResult => ({
  id,
  status: 'saved',
  garment: garment(id),
})
const failed = (
  id: string,
  code: Extract<ClosetImportResult, { status: 'failed' }>['code']
): ClosetImportResult => ({ id, status: 'failed', code })

const at = (name: string) => screen.getByTestId(`closet-import-${name}`)
const press = (name: string) => userEvent.click(at(name))

/** Opens the capture sheet; each confirm takes the next answer, and an extra one fails. */
function openSheet({
  sources = () => HttpResponse.json({ sources: [{ id: 'fixture', kind: 'receipt' }] }),
  candidates = [shirt, jeans],
  confirms = [],
}: {
  sources?: () => Response
  candidates?: ClosetImportReview['candidates']
  confirms?: (() => Response | Promise<Response>)[]
} = {}) {
  const asked = vi.fn()
  const confirmed: ClosetImportSelection['items'][] = []
  server.use(
    http.get('*/api/v1/wardrobe/imports/sources', () => {
      asked()
      return sources()
    }),
    http.post('*/api/v1/wardrobe/imports/review', () =>
      HttpResponse.json(draft(candidates))
    ),
    http.post('*/api/v1/wardrobe/imports/confirm', async ({ request }) => {
      confirmed.push(closetImportConfirmInputSchema.parse(await request.json()).items)
      const answer = confirms[confirmed.length - 1]
      return answer ? answer() : HttpResponse.json({}, { status: 418 })
    })
  )
  const onClose = vi.fn()
  const onBatchGarmentCommitted = vi.fn()
  render(
    <MobileGarmentCaptureModal
      visible
      onGarmentCommitted={vi.fn()}
      {...{ onClose, onBatchGarmentCommitted }}
    />
  )
  return { asked, confirmed, onClose, onBatchGarmentCommitted }
}

async function openReview(options?: Parameters<typeof openSheet>[0]) {
  const sheet = openSheet(options)
  await userEvent.click(await screen.findByTestId('closet-import-entry'))
  await screen.findByTestId('closet-import-row-0')
  return sheet
}

const results =
  (...rows: ClosetImportResult[]) =>
  () =>
    HttpResponse.json({ results: rows })

describe('CC-9.2 closet import on mobile', () => {
  let restoreAccessToken: () => void
  const originalBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = window.location.origin
    restoreAccessToken = setMobileAccessTokenResolver(() => 'test-access-token')
    setMobileApplicationUserId('import-member')
    fileSystem.files.clear()
    imageManipulator.manipulateAsync.mockReset().mockResolvedValue({
      uri: 'file:///cache/member-photo.jpeg',
      width: 900,
      height: 900,
    })
  })

  afterEach(() => {
    setMobileApplicationUserId(null)
    if (originalBaseUrl === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL
    else process.env.EXPO_PUBLIC_API_BASE_URL = originalBaseUrl
    restoreAccessToken()
    vi.restoreAllMocks()
  })

  it.each([
    { name: 'no source is open', sources: () => HttpResponse.json({ sources: [] }) },
    {
      name: 'the member is refused',
      sources: () => HttpResponse.json({ message: 'Forbidden' }, { status: 403 }),
    },
  ])('[P0] [9.2-FLAG] keeps the sheet as it was when $name', async ({ sources }) => {
    const { asked } = openSheet({ sources })
    await waitFor(() => expect(asked).toHaveBeenCalledOnce())
    await act(() => Promise.resolve())
    expect(screen.queryByTestId('closet-import-entry')).toBeNull()
    expect(screen.getByTestId('garment-batch-picker')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add from flat-lay photo' })).toBeVisible()
  })

  it('[P0] [9.2-REVIEW] saves only the kept pieces with the edited tags', async () => {
    const { confirmed, onClose, onBatchGarmentCommitted } = await openReview({
      confirms: [results(saved(shirt.id))],
    })
    for (const text of ['Shirt', 'Sample Brand', 'Blue', 'Top'])
      expect(at('row-0')).toHaveTextContent(text)
    expect(at('save')).toHaveTextContent('Add 2 pieces')

    await press('edit-0')
    await userEvent.click(screen.getByRole('button', { name: 'Outerwear' }))
    await userEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(at('row-0')).toHaveTextContent('Outerwear')
    await press('remove-1')
    expect(screen.queryByTestId('closet-import-row-1')).toBeNull()
    await press('save')

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed).toMatchObject([
      [{ id: shirt.id, token: shirt.token, tags: { category: 'outerwear' } }],
    ])
    expect(confirmed[0]).toHaveLength(1)
    expect(onBatchGarmentCommitted).toHaveBeenCalledExactlyOnceWith(
      garment(shirt.id),
      'test-access-token'
    )
  })

  it('[P1] [9.2-MATCH] leaves a possible match unselected until the member picks it', async () => {
    const { confirmed, onClose } = await openReview({
      candidates: [coat],
      confirms: [results(saved(coat.id))],
    })
    expect(at('match-0')).toHaveTextContent('You may already have this')
    const keep = screen.getByRole('checkbox', { name: 'I own this' })
    expect(keep).not.toBeChecked()
    expect(at('save')).toBeDisabled()
    await userEvent.click(keep)
    expect(keep).toBeChecked()
    await press('save')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed).toMatchObject([[{ id: coat.id }]])
  })

  it('[P1] [9.2-NOIMG] adds a piece without an image with the member photo and frees the copy', async () => {
    const copy = { uri: 'file:///cache/ImagePicker/scarf.jpg', width: 900, height: 900 }
    fileSystem.files.set(copy.uri, new Uint8Array([9]))
    fileSystem.files.set('file:///cache/member-photo.jpeg', new Uint8Array([1, 2, 3, 4]))
    imagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [copy],
    })
    const { confirmed, onClose } = await openReview({
      candidates: [scarf],
      confirms: [results(saved(scarf.id))],
    })
    expect(at('row-0')).toHaveTextContent('No picture yet')
    expect(screen.queryByTestId('closet-import-keep-0')).toBeNull()
    await press('photo-0')
    expect(await screen.findByTestId('closet-import-keep-0')).toBeChecked()
    expect([...fileSystem.files.keys()]).toEqual([])
    await press('save')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed).toMatchObject([[{ id: scarf.id, photo: 'AQIDBA==' }]])
  })

  it('[P1] [9.2-NOIMG] explains a photo that cannot be used', async () => {
    imagePicker.launchImageLibraryAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///library/scarf.jpg', width: 900, height: 900 }],
    })
    imageManipulator.manipulateAsync.mockRejectedValueOnce(new Error('Unreadable'))
    await openReview({ candidates: [scarf] })
    await press('photo-0')
    await waitFor(() =>
      expect(at('status-0')).toHaveTextContent('That photo did not work')
    )
    expect(at('save')).toBeDisabled()
  })

  it('[P0] [9.2-RACE] drops a photo picked before an account switch', async () => {
    const uri = 'file:///cache/ImagePicker/late.jpg'
    fileSystem.files.set(uri, new Uint8Array([9]))
    let finishPick!: (result: ImagePickerResult) => void
    const picked = new Promise<ImagePickerResult>((resolve) => {
      finishPick = resolve
    })
    imagePicker.launchImageLibraryAsync.mockReturnValueOnce(picked)
    await openReview({ candidates: [scarf] })
    await press('photo-0')
    act(() => setMobileApplicationUserId('another-member'))
    await act(async () => {
      finishPick({
        canceled: false,
        assets: [{ uri, width: 900, height: 900 }],
      } as ImagePickerResult)
      await picked
    })
    expect(screen.queryByTestId('closet-import-review')).toBeNull()
    expect(imageManipulator.manipulateAsync).not.toHaveBeenCalled()
    await waitFor(() => expect(fileSystem.files.has(uri)).toBe(false))
  })

  it('[P0] [9.2-RETRY] marks each result and retries only the unsaved piece', async () => {
    const { confirmed, onClose, onBatchGarmentCommitted } = await openReview({
      confirms: [
        results(saved(shirt.id), { id: jeans.id, status: 'in_progress' }),
        results(saved(jeans.id)),
      ],
    })
    await press('save')
    await waitFor(() => expect(at('status-0')).toHaveTextContent('Added to your closet'))
    expect(at('status-1')).toHaveTextContent('Try again in a few minutes')
    expect(screen.queryByTestId('closet-import-edit-1')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await press('save')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed[1]).toEqual([confirmed[0]![1]])
    expect(onBatchGarmentCommitted).toHaveBeenCalledTimes(2)
  })

  it('[P0] [9.2-LOST] repeats the same submission after a lost response', async () => {
    const { confirmed, onClose } = await openReview({
      confirms: [() => HttpResponse.error(), results(saved(shirt.id), saved(jeans.id))],
    })
    await press('save')
    await waitFor(() => expect(at('status-0')).toHaveTextContent('Not confirmed yet'))
    await press('save')
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed[1]).toEqual(confirmed[0])
  })

  it('[P0] [9.2-RETRY] offers Done when nothing is left to retry', async () => {
    const { onClose, confirmed } = await openReview({
      confirms: [results(saved(shirt.id), failed(jeans.id, 'IMPORT_UNAVAILABLE'))],
    })
    await press('save')
    await userEvent.click(await screen.findByTestId('closet-import-done'))
    expect(onClose).toHaveBeenCalledOnce()
    expect(confirmed).toHaveLength(1)
  })

  it('[P0] [9.2-RACE] ignores a late save after an account switch', async () => {
    let answer!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => {
      answer = resolve
    })
    const { asked, confirmed, onClose, onBatchGarmentCommitted } = await openReview({
      confirms: [() => pending],
    })
    await press('save')
    await waitFor(() => expect(confirmed).toHaveLength(1))
    act(() => setMobileApplicationUserId('another-member'))
    expect(screen.queryByTestId('closet-import-review')).toBeNull()
    await act(async () => {
      answer(results(saved(shirt.id), saved(jeans.id))())
      await pending
    })
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(2))
    expect(onBatchGarmentCommitted).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})
