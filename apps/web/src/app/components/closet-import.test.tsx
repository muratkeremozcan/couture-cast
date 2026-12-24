// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import {
  closetImportConfirmInputSchema,
  closetImportReviewResponseSchema,
  type ClosetImportResult,
  type ClosetImportReview,
} from '@couture/api-client/contracts/http'
import { GarmentCaptureModal } from './garment-capture-modal'
import { getI18n } from '../../i18n'
import * as wardrobe from '../../lib/wardrobe'
import { setUploadAttemptAccount } from '../../lib/upload-attempts'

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

type Reply = () => Response | Promise<Response>

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** Opens the capture sheet against one answer per import route; confirms are answered in order. */
function openSheet({
  sources = () => Response.json({ sources: [{ id: 'fixture', kind: 'receipt' }] }),
  review = () => Response.json(draft([shirt, jeans])),
  confirms = [],
}: { sources?: Reply; review?: Reply; confirms?: Reply[] } = {}) {
  const calls: { route: string; body: unknown }[] = []
  const answers = [...confirms]
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const route = new URL(url, 'https://web.example.test').pathname.split('/imports/')[1]
    if (!route) throw new Error(`Unexpected request: ${url}`)
    calls.push({
      route,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    if (route === 'sources') return sources()
    if (route === 'review') return review()
    const answer = answers.shift()
    if (!answer) throw new Error('Unexpected confirm')
    return answer()
  })
  const onClose = vi.fn()
  const onBatchGarmentCommitted = vi.fn()
  render(<GarmentCaptureModal isOpen {...{ onClose, onBatchGarmentCommitted }} />, {
    wrapper: ({ children }) => (
      <I18nextProvider i18n={getI18n()}>{children}</I18nextProvider>
    ),
  })
  const confirmed = () =>
    calls
      .filter(({ route }) => route === 'confirm')
      .map(({ body }) => closetImportConfirmInputSchema.parse(body).items)
  return { calls, confirmed, onClose, onBatchGarmentCommitted, user: userEvent.setup() }
}

const at = (name: string) => screen.getByTestId(`closet-import-${name}`)
const results =
  (...rows: ClosetImportResult[]) =>
  () =>
    Response.json({ results: rows })

async function openReview(options?: Parameters<typeof openSheet>[0]) {
  const sheet = openSheet(options)
  await sheet.user.click(await screen.findByTestId('closet-import-entry'))
  await screen.findByTestId('closet-import-row-0')
  return sheet
}

beforeEach(() => {
  setUploadAttemptAccount('import-member')
  window.sessionStorage.setItem(
    wardrobe.WEB_ACCESS_TOKEN_STORAGE_KEY,
    'synthetic-import-bearer'
  )
})

afterEach(() => {
  cleanup()
  setUploadAttemptAccount(null)
  window.sessionStorage.removeItem(wardrobe.WEB_ACCESS_TOKEN_STORAGE_KEY)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('CC-9.2 closet import on web', () => {
  it.each<{ name: string; sources: Reply }>([
    { name: 'no source is open', sources: () => Response.json({ sources: [] }) },
    {
      name: 'the member is refused',
      sources: () => Response.json({ message: 'Forbidden' }, { status: 403 }),
    },
    {
      name: 'the request fails',
      sources: () => Promise.reject(new TypeError('offline')),
    },
  ])('[P0] [9.2-FLAG] keeps the sheet as it was when $name', async ({ sources }) => {
    const { calls } = openSheet({ sources })
    await waitFor(() => expect(calls).toHaveLength(1))
    await act(() => Promise.resolve())
    expect(screen.queryByTestId('closet-import-entry')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add from flat-lay photo' })).toBeVisible()
    expect(screen.getByTestId('garment-batch-picker')).toBeVisible()
  })

  it('[P0] [9.2-REVIEW] shows each piece and saves only the kept ones with the edited tags', async () => {
    const { user, confirmed, onClose, onBatchGarmentCommitted } = await openReview({
      confirms: [results(saved(shirt.id))],
    })
    expect(screen.getByRole('dialog', { name: 'Review import' })).toBeVisible()
    const row = at('row-0')
    for (const text of ['Shirt', 'Sample Brand', 'Blue', 'Top'])
      expect(row).toHaveTextContent(text)
    expect(within(row).getByRole('img', { name: 'Shirt' })).toBeVisible()
    expect(at('review')).toHaveTextContent('From a receipt')
    expect(at('review').textContent).not.toMatch(/[$€£]/)
    expect(at('save')).toHaveTextContent('Add 2 pieces')

    await user.click(at('edit-0'))
    const category = screen.getByRole('combobox', { name: 'Category' })
    expect(category).toHaveFocus()
    await user.selectOptions(category, 'outerwear')
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(at('edit-0')).toHaveFocus()
    expect(at('row-0')).toHaveTextContent('Outerwear')

    await user.click(at('remove-1'))
    expect(screen.queryByTestId('closet-import-row-1')).toBeNull()
    expect(at('review')).toHaveFocus()
    await user.click(at('save'))

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed()).toEqual([
      [
        {
          id: shirt.id,
          token: shirt.token,
          tags: expect.objectContaining({ category: 'outerwear' }) as unknown,
        },
      ],
    ])
    expect(onBatchGarmentCommitted).toHaveBeenCalledExactlyOnceWith(garment(shirt.id))
  })

  it('[P1] [9.2-MATCH] explains a possible match and leaves the choice to the member', async () => {
    const { user, confirmed, onClose } = await openReview({
      review: () => Response.json(draft([coat])),
      confirms: [results(saved(coat.id))],
    })
    expect(at('match-0')).toHaveTextContent('You may already have this')
    const keep = screen.getByRole('checkbox', { name: 'I own this' })
    expect(keep).not.toBeChecked()
    expect(keep).toHaveAccessibleDescription(/Coat.*You may already have this/)
    expect(at('save')).toBeDisabled()

    await user.click(keep)
    await user.click(at('save'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed()).toMatchObject([[{ id: coat.id }]])
  })

  it('[P1] [9.2-NOIMG] keeps a piece without an image and adds it with the member photo', async () => {
    const prepare = vi
      .spyOn(wardrobe, 'prepareGarmentImage')
      .mockRejectedValueOnce(new Error('Unreadable'))
      .mockResolvedValueOnce({
        blob: new Blob(['member-photo'], { type: 'image/webp' }),
        widthPx: 400,
        heightPx: 400,
        mimeType: 'image/webp',
        sha256: 'synthetic',
        backgroundRemoved: false,
      })
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = () => 'blob:member-photo'
        static revokeObjectURL = () => undefined
      }
    )
    const { user, confirmed, onClose } = await openReview({
      review: () => Response.json(draft([scarf])),
      confirms: [results(saved(scarf.id))],
    })
    expect(at('row-0')).toHaveTextContent('No picture yet')
    expect(screen.queryByTestId('closet-import-keep-0')).toBeNull()
    expect(at('save')).toBeDisabled()

    const photo = () => new File(['photo'], 'scarf.jpg', { type: 'image/jpeg' })
    await user.click(at('photo-0'))
    await user.upload(at('photo-input'), photo())
    await waitFor(() =>
      expect(at('status-0')).toHaveTextContent('That photo did not work')
    )
    expect(at('save')).toBeDisabled()

    await user.click(at('photo-0'))
    await user.upload(at('photo-input'), photo())
    expect(await screen.findByTestId('closet-import-keep-0')).toBeChecked()
    expect(prepare).toHaveBeenCalledTimes(2)
    await user.click(at('save'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(confirmed()).toMatchObject([
      [{ id: scarf.id, photo: Buffer.from('member-photo').toString('base64') }],
    ])
  })

  it.each([
    { name: 'saves the first size that fits', sizes: [600 * 1024 + 1, 64], fits: true },
    {
      name: 'refuses a photo no size makes small enough',
      sizes: [600 * 1024 + 1, 600 * 1024 + 1, 600 * 1024 + 1],
      fits: false,
    },
  ])('[P1] [9.2-NOIMG] $name', async ({ sizes, fits }) => {
    const prepare = vi.spyOn(wardrobe, 'prepareGarmentImage')
    for (const size of sizes)
      prepare.mockResolvedValueOnce({
        blob: new Blob([new Uint8Array(size)], { type: 'image/webp' }),
        widthPx: 512,
        heightPx: 512,
        mimeType: 'image/webp',
        sha256: 'synthetic',
        backgroundRemoved: false,
      })
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = () => 'blob:member-photo'
        static revokeObjectURL = () => undefined
      }
    )
    const { user } = await openReview({ review: () => Response.json(draft([scarf])) })
    await user.click(at('photo-0'))
    await user.upload(
      at('photo-input'),
      new File(['photo'], 'scarf.jpg', { type: 'image/jpeg' })
    )
    if (fits) expect(await screen.findByTestId('closet-import-keep-0')).toBeChecked()
    else
      await waitFor(() =>
        expect(at('status-0')).toHaveTextContent('That photo did not work')
      )
    expect(prepare.mock.calls.map((call) => call[4])).toEqual(
      [1024, 768, 512].slice(0, sizes.length)
    )
  })

  it('[P0] [9.2-NOIMG] says a photo is being prepared and holds the save', async () => {
    const pending = deferred<wardrobe.PreparedImage>()
    vi.spyOn(wardrobe, 'prepareGarmentImage').mockReturnValueOnce(pending.promise)
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = () => 'blob:member-photo'
        static revokeObjectURL = () => undefined
      }
    )
    const { user } = await openReview({
      review: () => Response.json(draft([shirt, scarf])),
    })
    expect(at('save')).toBeEnabled()
    await user.click(at('photo-1'))
    await user.upload(
      at('photo-input'),
      new File(['photo'], 'scarf.jpg', { type: 'image/jpeg' })
    )
    expect(at('status-1')).not.toBeEmptyDOMElement()
    expect(at('save')).toBeDisabled()
    await act(async () => {
      pending.resolve({
        blob: new Blob(['member-photo'], { type: 'image/webp' }),
        widthPx: 400,
        heightPx: 400,
        mimeType: 'image/webp',
        sha256: 'synthetic',
        backgroundRemoved: false,
      })
      await pending.promise
    })
    await waitFor(() => expect(at('save')).toBeEnabled())
    expect(at('save')).toHaveTextContent('Add 2 pieces')
  })

  it('[P0] [9.2-RETRY] marks each result, focuses the unsaved piece and retries only that one', async () => {
    const { user, confirmed, onClose, onBatchGarmentCommitted } = await openReview({
      confirms: [
        results(saved(shirt.id), { id: jeans.id, status: 'in_progress' }),
        results(saved(jeans.id)),
      ],
    })
    await user.click(at('save'))
    await waitFor(() => expect(at('status-0')).toHaveTextContent('Added to your closet'))
    expect(at('status-1')).toHaveTextContent('Try again in a few minutes')
    expect(screen.getByRole('alert')).toHaveTextContent('not confirmed')
    expect(at('row-1')).toHaveFocus()
    for (const control of ['edit-0', 'remove-0', 'keep-0', 'edit-1', 'remove-1'])
      expect(screen.queryByTestId(`closet-import-${control}`)).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    await user.click(at('save'))
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    const [first, second] = confirmed()
    expect(second).toEqual([first![1]])
    expect(onBatchGarmentCommitted).toHaveBeenCalledTimes(2)
  })

  it('[P0] [9.2-RETRY] offers Done when nothing is left to retry', async () => {
    const { user, confirmed, onClose } = await openReview({
      confirms: [results(saved(shirt.id), failed(jeans.id, 'IMPORT_UNAVAILABLE'))],
    })
    await user.click(at('save'))
    const done = await screen.findByTestId('closet-import-done')
    expect(at('status-1')).toHaveTextContent('Import this piece again later')
    expect(screen.queryByTestId('closet-import-save')).toBeNull()
    await user.click(done)
    expect(onClose).toHaveBeenCalledOnce()
    expect(confirmed()).toHaveLength(1)
  })

  it('[P0] [9.2-RACE] clears the pieces and ignores a late save after an account switch', async () => {
    const pending = deferred<Response>()
    const { user, calls, onClose, onBatchGarmentCommitted } = await openReview({
      confirms: [() => pending.promise],
    })
    await user.click(at('save'))
    expect(at('save')).toBeDisabled()
    act(() => setUploadAttemptAccount('another-member'))
    expect(screen.queryByTestId('closet-import-review')).toBeNull()
    await act(async () => {
      pending.resolve(results(saved(shirt.id), saved(jeans.id))())
      await pending.promise
    })
    expect(onBatchGarmentCommitted).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    // The new account asks for its own sources.
    expect(calls.filter(({ route }) => route === 'sources')).toHaveLength(2)
  })

  it('[P0] [9.2-RACE] cancels a review without saving', async () => {
    const { user, confirmed, onClose } = await openReview()
    await user.click(at('cancel'))
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByTestId('closet-import-review')).toBeNull()
    expect(confirmed()).toEqual([])
  })

  it.each([
    { status: 400, code: 'IMPORT_INVALID', message: 'This review expired' },
    { status: 403, code: 'GUARDIAN_CONSENT_REQUIRED', message: 'guardian' },
    { status: 503, code: 'IMPORT_DISABLED', message: 'Could not get your pieces' },
  ])(
    '[P0] [9.2-REVOKE] returns to the sheet with guidance for $code',
    async ({ status, code, message }) => {
      const { user } = await openReview({
        confirms: [() => Response.json({ message: code }, { status })],
      })
      await user.click(at('save'))
      expect((await screen.findByRole('alert')).textContent?.toLowerCase()).toContain(
        message.toLowerCase()
      )
      expect(screen.queryByTestId('closet-import-review')).toBeNull()
      expect(screen.getByTestId('garment-batch-picker')).toBeVisible()
    }
  )
})
