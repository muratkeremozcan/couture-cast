// Learning path Step 93: Face privacy for shared photos.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-93-face-privacy-for-shared-photos
import { createHash } from 'node:crypto'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { preparedShareCardFixture } from '@couture/api-client/testing/share-card-fixture'
import { http, HttpResponse } from 'msw'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { browserAnalytics } from '../../analytics/browser-analytics'
import enUS from '../../i18n/locales/en-US.json'
import type { CoveredShareCard } from '../../lib/share-card-face-privacy'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import {
  endpoint,
  handoff,
  open,
  requests,
  setupShareCardDialog,
} from '../../test-utils/share-card-dialog'
import type { ShareCardFacePrivacy } from './share-card-face-privacy'

const communityPhoto = { kind: 'community_post', postId: 'own-photo' } as const
const identity = vi.hoisted(() => ({ member: 'member-one' as string | null }))
vi.mock('../../lib/web-session', () => ({ webSessionIdentity: () => identity.member }))

let edited: CoveredShareCard
vi.mock('./share-card-face-privacy', () => ({
  ShareCardFacePrivacy: ({
    reviewed,
    busy,
    onReviewChange,
  }: ComponentProps<typeof ShareCardFacePrivacy>) => (
    <>
      <div data-testid="covered-preview">{reviewed?.sha256}</div>
      <button
        type="button"
        disabled={busy}
        onClick={() => onReviewChange(reviewed ? null : edited)}
      >
        {reviewed ? enUS.shareCardPrivacy.edit : enUS.shareCardPrivacy.review}
      </button>
    </>
  ),
}))

const webShare = vi.fn<(data: { files: File[] }) => Promise<void>>()
const capabilitiesEndpoint = 'http://localhost:3001/api/v1/share-cards/capabilities'
const approved = () => HttpResponse.json({ data: preparedShareCardFixture })
const editAction = (name: string) => screen.getByRole('button', { name })
const saveButton = () => screen.getByTestId('share-card-save')
const shareButton = () => screen.getByTestId('share-card-share')
const authorizationRequest = (purpose: 'save' | 'share') => ({
  source: communityPhoto,
  locale: 'en-US',
  watermark: true,
  purpose,
  expectedSha256: preparedShareCardFixture.sha256,
})

// The child editor tests own PNG encoding. Distinct immutable payloads let this test
// verify that the parent forwards the reviewed bytes through its real export helpers.
function makeEdit(label: string): CoveredShareCard {
  return {
    blob: new Blob([label], { type: 'image/png' }),
    sha256: createHash('sha256').update(label).digest('hex'),
  }
}

const fileDigest = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      resolve(
        createHash('sha256')
          .update(new Uint8Array(reader.result as ArrayBuffer))
          .digest('hex')
      )
    reader.onerror = () => reject(new Error('Could not read the shared File'))
    reader.readAsArrayBuffer(file)
  })

function usePrepareResponses(respond: (purpose: string) => Response = approved) {
  useMswHandlers(
    http.get(capabilitiesEndpoint, () =>
      HttpResponse.json({ data: { nativeShare: true } })
    ),
    http.post(endpoint, async ({ request }) => {
      const body = (await request.json()) as { purpose: string }
      requests.push(body)
      return respond(body.purpose)
    })
  )
}

async function beginEditing() {
  const original = await open(communityPhoto)
  fireEvent.load(original)
  await screen.findByTestId('share-card-share')
  await userEvent.click(editAction(enUS.shareCardPrivacy.hide))
  expect(screen.getByTestId('covered-preview')).toBeEmptyDOMElement()
  return original
}

async function reviewEdit() {
  await userEvent.click(editAction(enUS.shareCardPrivacy.review))
  expect(screen.getByTestId('covered-preview')).toHaveTextContent(edited.sha256)
  expect(saveButton()).toBeEnabled()
  expect(shareButton()).not.toHaveAttribute('aria-disabled')
}

async function expireShareActivation() {
  webShare.mockRejectedValueOnce(
    new DOMException('Activation expired', 'NotAllowedError')
  )
  await userEvent.click(shareButton())
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(enUS.shareCard.shareTapAgain)
  )
}

setupShareCardDialog(identity)

describe('face privacy in the web share-card dialog', () => {
  beforeEach(() => {
    edited = makeEdit('reviewed card')
    webShare.mockReset().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { configurable: true, value: webShare })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: () => true,
    })
    vi.spyOn(browserAnalytics, 'capture').mockImplementation(() => undefined)
    usePrepareResponses()
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'share')
    Reflect.deleteProperty(navigator, 'canShare')
  })

  it('requires a reviewed preview and sends its bytes using fresh base authorization', async () => {
    const downloadURL = vi.spyOn(URL, 'createObjectURL')
    await beginEditing()
    expect(screen.queryByTestId('share-card-preview')).not.toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
    expect(shareButton()).toBeDisabled()
    fireEvent.click(saveButton())
    fireEvent.click(shareButton())
    expect(requests).toHaveLength(1)
    expect(handoff).not.toHaveBeenCalled()
    expect(webShare).not.toHaveBeenCalled()

    await reviewEdit()
    await userEvent.click(saveButton())
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(enUS.shareCard.downloadStarted)
    )
    expect(downloadURL).toHaveBeenCalledExactlyOnceWith(edited.blob)
    expect(handoff).toHaveBeenCalledOnce()

    await userEvent.click(shareButton())
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(enUS.shareCard.sentToApp)
    )
    expect(requests).toEqual([
      expect.objectContaining({ purpose: 'preview' }),
      authorizationRequest('save'),
      authorizationRequest('share'),
    ])
    const { files } = webShare.mock.calls[0]![0]
    expect(files).toHaveLength(1)
    expect(files[0]).toMatchObject({ name: 'couturecast-card.png', type: 'image/png' })
    expect(await fileDigest(files[0]!)).toBe(edited.sha256)
  })

  it('drops the cached share File when Edit covers invalidates the review', async () => {
    await beginEditing()
    await reviewEdit()
    await expireShareActivation()
    const former = edited

    await userEvent.click(editAction(enUS.shareCardPrivacy.edit))
    expect(shareButton()).toBeDisabled()
    expect(saveButton()).toBeDisabled()
    expect(screen.getByTestId('covered-preview')).toBeEmptyDOMElement()
    edited = makeEdit('replacement review')
    await reviewEdit()

    fireEvent.click(shareButton())
    expect(webShare).toHaveBeenCalledTimes(1)
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(enUS.shareCard.sentToApp)
    )
    expect(requests.slice(1)).toEqual([
      authorizationRequest('share'),
      authorizationRequest('share'),
    ])
    expect(await fileDigest(webShare.mock.calls[0]![0].files[0]!)).toBe(former.sha256)
    expect(await fileDigest(webShare.mock.calls[1]![0].files[0]!)).toBe(edited.sha256)
  })

  it('requires a fresh original image load and clears review state on a later edit', async () => {
    const original = await beginEditing()
    await reviewEdit()
    await userEvent.click(editAction(enUS.shareCardPrivacy.original))

    const returned = screen.getByTestId('share-card-preview')
    expect(returned).not.toBe(original)
    expect(returned).toHaveAttribute('src', original.getAttribute('src'))
    expect(saveButton()).toBeDisabled()
    expect(shareButton()).toBeDisabled()
    expect(editAction(enUS.shareCardPrivacy.hide)).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    fireEvent.click(editAction(enUS.shareCardPrivacy.hide))
    expect(screen.queryByTestId('covered-preview')).not.toBeInTheDocument()

    fireEvent.load(returned)
    await userEvent.click(editAction(enUS.shareCardPrivacy.hide))
    expect(screen.getByTestId('covered-preview')).toBeEmptyDOMElement()
    expect(saveButton()).toBeDisabled()
    expect(shareButton()).toBeDisabled()
    expect(requests).toHaveLength(1)
  })

  it.each([
    ['save', 404],
    ['share', 404],
    ['share', 403],
  ] as const)(
    'requires a new covered preview when %s returns %s for the source',
    async (purpose, status) => {
      await beginEditing()
      await reviewEdit()
      usePrepareResponses((action) =>
        action === purpose
          ? HttpResponse.json({ code: 'source_unavailable' }, { status })
          : approved()
      )
      await userEvent.click(purpose === 'save' ? saveButton() : shareButton())
      expect(await screen.findByRole('alert')).toHaveTextContent(
        enUS.shareCard.sourceUnavailable
      )
      expect(screen.queryByTestId('share-card-preview')).not.toBeInTheDocument()
      expect(screen.queryByTestId('covered-preview')).not.toBeInTheDocument()
      expect(saveButton()).toHaveAttribute('aria-disabled', 'true')
      expect(shareButton()).toHaveAttribute('aria-disabled', 'true')
      expect(requests[1]).toEqual(authorizationRequest(purpose))

      await userEvent.click(editAction(enUS.shareCard.refresh))
      expect(await screen.findByTestId('covered-preview')).toBeEmptyDOMElement()
      expect(editAction(enUS.shareCardPrivacy.original)).toBeInTheDocument()
      expect(saveButton()).toBeDisabled()
      expect(shareButton()).toBeDisabled()
      expect(handoff).not.toHaveBeenCalled()
      expect(webShare).not.toHaveBeenCalled()
    }
  )

  it('preserves the reviewed Download after the server disables Web Share', async () => {
    const downloadURL = vi.spyOn(URL, 'createObjectURL')
    await beginEditing()
    await reviewEdit()
    usePrepareResponses((purpose) =>
      purpose === 'share'
        ? HttpResponse.json({ code: 'share_disabled' }, { status: 403 })
        : approved()
    )
    await userEvent.click(shareButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(enUS.shareCard.shareFailed)
    expect(screen.queryByTestId('share-card-share')).not.toBeInTheDocument()
    expect(screen.getByTestId('covered-preview')).toHaveTextContent(edited.sha256)
    expect(webShare).not.toHaveBeenCalled()

    await userEvent.click(saveButton())
    await waitFor(() => expect(handoff).toHaveBeenCalledOnce())
    expect(downloadURL).toHaveBeenCalledExactlyOnceWith(edited.blob)
    expect(requests.slice(1)).toEqual([
      authorizationRequest('share'),
      authorizationRequest('save'),
    ])
  })

  it('fences the cached File against a live member switch before its event is observed', async () => {
    await beginEditing()
    await reviewEdit()
    await expireShareActivation()

    identity.member = 'member-two'
    fireEvent.click(shareButton())
    fireEvent.click(saveButton())
    expect(requests).toHaveLength(2)
    expect(webShare).toHaveBeenCalledTimes(1)
    expect(handoff).not.toHaveBeenCalled()

    act(() => {
      window.dispatchEvent(new Event('couture:session'))
    })
    expect(screen.queryByTestId('covered-preview')).not.toBeInTheDocument()
    expect(screen.queryByTestId('share-card-preview')).not.toBeInTheDocument()
    expect(await screen.findByTestId('covered-preview')).toBeEmptyDOMElement()
    expect(saveButton()).toBeDisabled()
    await waitFor(() => expect(shareButton()).toBeDisabled())
    expect(webShare).toHaveBeenCalledTimes(1)
  })
})
