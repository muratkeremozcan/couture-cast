// Learning path Step 93: Face privacy for shared photos.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-93-face-privacy-for-shared-photos
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparedShareCardFixture } from '@couture/api-client/testing/share-card-fixture'
import { currentI18n } from '../../i18n'
import enUS from '../../i18n/locales/en-US.json'
import * as facePrivacy from '../../lib/share-card-face-privacy'
import { ShareCardFacePrivacy } from './share-card-face-privacy'

const copy = enUS.shareCardPrivacy
const suggestion: facePrivacy.FaceCover = { x: 120, y: 300, width: 128, height: 146 }
const covered: facePrivacy.CoveredShareCard = {
  blob: new Blob(['covered'], { type: 'image/png' }),
  sha256: 'edited-sha',
}
const previewUrl = 'blob:covered-share-card'
const decode = vi.fn<() => Promise<void>>()
const detect = vi.fn<facePrivacy.ShareCardFaceDetector['detect']>()
const createObjectURL = vi.fn<(blob: Blob) => string>()
const revokeObjectURL = vi.fn<(url: string) => void>()
const button = (name: string) => screen.getByRole('button', { name })
const preview = () => screen.getByTestId('share-card-preview')

beforeEach(async () => {
  await currentI18n().changeLanguage('en-US')
  decode.mockReset().mockResolvedValue(undefined)
  detect.mockReset().mockResolvedValue([])
  createObjectURL.mockReset().mockReturnValue(previewUrl)
  revokeObjectURL.mockReset()
  vi.stubGlobal(
    'Image',
    class {
      src = ''
      decode = decode
    }
  )
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL
      static revokeObjectURL = revokeObjectURL
    }
  )
  vi.spyOn(facePrivacy.browserShareCardFaceDetector, 'detect').mockImplementation(detect)
  vi.spyOn(facePrivacy, 'coverShareCardFaces').mockResolvedValue(covered)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function openEditor() {
  const onReview = vi.fn<(value: facePrivacy.CoveredShareCard | null) => void>()
  const cancelPlacement = { current: null as (() => boolean) | null }
  function Editor() {
    const [reviewed, setReviewed] = useState<facePrivacy.CoveredShareCard | null>(null)
    return (
      <ShareCardFacePrivacy
        card={preparedShareCardFixture}
        busy={false}
        reviewed={reviewed}
        onReviewChange={(value) => {
          onReview(value)
          setReviewed(value)
        }}
        cancelPlacement={cancelPlacement}
      />
    )
  }
  return { ...render(<Editor />), onReview, cancelPlacement }
}

async function loadEditedPreview() {
  await waitFor(() => expect(preview()).toHaveAttribute('src', previewUrl))
  fireEvent.load(preview())
}

describe('share-card face privacy editor', () => {
  it('reviews the loaded suggested PNG, returns to editing, and undoes the only cover', async () => {
    detect.mockResolvedValueOnce([suggestion])
    const { onReview } = openEditor()
    expect(screen.getByRole('heading', { name: copy.hide })).toHaveFocus()
    expect(button(copy.review)).toBeDisabled()
    await loadEditedPreview()
    expect(createObjectURL).toHaveBeenCalledWith(covered.blob)
    expect(preview()).toHaveAttribute('data-sha256', covered.sha256)
    expect(preview()).toHaveAttribute('draggable', 'false')
    expect(preview()).toHaveClass('pointer-events-none')
    expect(fireEvent.contextMenu(preview())).toBe(false)

    fireEvent.click(button(copy.review))
    expect(onReview.mock.lastCall?.[0]).toBe(covered)
    expect(screen.getByRole('heading', { name: copy.editedPreview })).toHaveFocus()
    expect(screen.queryByRole('button', { name: copy.coverArea })).toBeNull()

    fireEvent.click(button(copy.edit))
    expect(onReview).toHaveBeenLastCalledWith(null)
    expect(screen.getByRole('heading', { name: copy.hide })).toHaveFocus()
    expect(preview()).toHaveAttribute('src', previewUrl)
    fireEvent.click(button(copy.undo))
    expect(button(copy.coverArea)).toHaveFocus()
    expect(button(copy.review)).toBeDisabled()
    expect(preview()).toHaveAttribute('data-sha256', preparedShareCardFixture.sha256)
    expect(revokeObjectURL).toHaveBeenCalledWith(previewUrl)
  })

  it('retires delayed detection on the first corner and completes placement with the marker controls', async () => {
    const late = Promise.withResolvers<readonly facePrivacy.FaceCover[]>()
    detect.mockReturnValueOnce(late.promise)
    const { cancelPlacement } = openEditor()
    await waitFor(() => expect(detect).toHaveBeenCalledOnce())
    const signal = detect.mock.calls[0]![1]
    const placement = button(copy.coverArea)
    expect(screen.getByRole('status')).toHaveTextContent(copy.checking)
    fireEvent.keyDown(placement, { key: 'Enter' })
    expect(signal.aborted).toBe(true)
    expect(screen.getByRole('status')).toHaveTextContent(copy.secondCorner)
    await act(async () => {
      late.resolve([suggestion])
      await late.promise
    })
    expect(facePrivacy.coverShareCardFaces).not.toHaveBeenCalled()
    act(() => expect(cancelPlacement.current?.()).toBe(true))
    expect(cancelPlacement.current?.()).toBe(false)
    expect(button(copy.undo)).toBeDisabled()

    const move = button(copy.moveMarker)
    fireEvent.click(move)
    expect(move).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(button(copy.ArrowLeft))
    fireEvent.click(button(copy.ArrowUp))
    expect(button(copy.undo)).toBeDisabled()
    fireEvent.click(button(copy.markCorner))
    expect(screen.getByRole('status')).toHaveTextContent(copy.secondCorner)
    fireEvent.keyDown(placement, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(placement, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(placement, { key: ' ', repeat: true })
    expect(facePrivacy.coverShareCardFaces).not.toHaveBeenCalled()
    fireEvent.keyDown(placement, { key: ' ' })
    await loadEditedPreview()
    expect(facePrivacy.coverShareCardFaces).toHaveBeenCalledWith(
      expect.anything(),
      [{ x: 500, y: 650, width: 40, height: 40 }],
      expect.any(AbortSignal)
    )
    expect(button(copy.review)).toBeEnabled()
  })

  it('returns retry focus to placement with a pending corner and to Review when ready', async () => {
    const failed = Promise.withResolvers<facePrivacy.CoveredShareCard>()
    vi.mocked(facePrivacy.coverShareCardFaces).mockReturnValueOnce(failed.promise)
    detect.mockResolvedValueOnce([suggestion])
    openEditor()
    await waitFor(() => expect(facePrivacy.coverShareCardFaces).toHaveBeenCalledOnce())
    const placement = button(copy.coverArea)
    fireEvent.keyDown(placement, { key: 'Enter' })
    await act(async () => {
      failed.reject(new Error('encode failed'))
      await failed.promise.catch(() => undefined)
    })
    let retry = button(copy.retryPreview)
    expect(screen.getByRole('alert')).toHaveTextContent(copy.renderFailed)
    expect(retry).toHaveFocus()
    fireEvent.click(retry)
    await loadEditedPreview()
    expect(placement).toHaveFocus()
    expect(button(copy.review)).toBeDisabled()
    fireEvent.click(button(copy.undo))
    expect(button(copy.review)).toBeEnabled()

    fireEvent.error(preview())
    retry = button(copy.retryPreview)
    expect(retry).toHaveFocus()
    fireEvent.click(retry)
    await loadEditedPreview()
    expect(button(copy.review)).toBeEnabled()
    expect(button(copy.review)).toHaveFocus()
  })

  it('ignores a pointer without capture and composes a downward drag with capture', async () => {
    openEditor()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(copy.manual))
    const placement = button(copy.coverArea)
    const capture = vi.fn().mockImplementationOnce(() => {
      throw new DOMException('Pointer ended', 'NotFoundError')
    })
    Object.defineProperty(placement, 'setPointerCapture', { value: capture })
    vi.spyOn(placement, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 936, 900)
    )
    const start = { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 80 }
    const end = { ...start, clientX: 180, clientY: 210 }
    fireEvent.pointerDown(placement, start)
    fireEvent.pointerUp(placement, end)
    expect(facePrivacy.coverShareCardFaces).not.toHaveBeenCalled()

    fireEvent.pointerDown(placement, start)
    fireEvent.pointerMove(placement, end)
    fireEvent.pointerCancel(placement, end)
    fireEvent.pointerUp(placement, end)
    expect(facePrivacy.coverShareCardFaces).not.toHaveBeenCalled()

    fireEvent.pointerDown(placement, start)
    fireEvent.pointerMove(placement, end)
    fireEvent.pointerUp(placement, end)
    await loadEditedPreview()
    expect(facePrivacy.coverShareCardFaces).toHaveBeenCalledWith(
      expect.anything(),
      [{ x: 172, y: 320, width: 80, height: 130 }],
      expect.any(AbortSignal)
    )
  })
})
