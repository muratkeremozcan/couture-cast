// Step 101: only the matching account, card and render generation may retain a privacy draft.
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { preparedShareCardFixture as card } from '@couture/api-client/testing/share-card-fixture'
import type { PreparedShareCard } from '@couture/api-client'
import type { CoveredShareCard } from './share-card-face-cover'
import type { coverShareCardFaces } from './share-card-face-privacy'

const { renderCovers } = vi.hoisted(() => ({
  renderCovers: vi.fn<typeof coverShareCardFaces>(),
}))
vi.mock('./share-card-face-privacy.js', () => ({ coverShareCardFaces: renderCovers }))

import { useShareCardFaceDraft } from './use-share-card-face-draft'
const covers = [{ x: 72, y: 240, width: 20, height: 30 }]
const saved = { scope: 'owned-community-card', originalSha256: card.sha256, covers }
const covered: CoveredShareCard = {
  originalSha256: card.sha256,
  card: { ...card, sha256: '1'.repeat(64) },
}
const owns = () => true

beforeEach(() => {
  renderCovers.mockReset().mockResolvedValue(covered)
})

describe('native face draft scope and render ownership', () => {
  it('ignores updates and review for a missing original, including an empty discard', async () => {
    const retain = vi.fn()
    const failed = vi.fn()
    const { result } = renderHook(() =>
      useShareCardFaceDraft(saved.scope, undefined, saved, retain)
    )
    act(() => {
      result.current.update(covers)
      result.current.fail()
      result.current.discard(true)
    })
    await act(() => result.current.review(owns, failed))
    expect(result.current.draft).toBeNull()
    expect(renderCovers).not.toHaveBeenCalled()
    expect(failed).not.toHaveBeenCalled()
    expect(retain).not.toHaveBeenCalled()
  })

  it('requires current ownership and a nonempty draft before starting any render', async () => {
    const failed = vi.fn()
    const { result } = renderHook(() =>
      useShareCardFaceDraft(saved.scope, card, undefined, undefined)
    )
    await act(() => result.current.review(owns, failed))
    act(() => result.current.update(covers))
    await act(() => result.current.review(() => false, failed))
    expect(renderCovers).not.toHaveBeenCalled()
    act(() => result.current.update([]))
    await act(() => result.current.review(owns, failed))
    expect(result.current.draft).toMatchObject({ covers: [], status: 'editing' })
    expect(renderCovers).not.toHaveBeenCalled()
    expect(failed).not.toHaveBeenCalled()
  })

  it('clears local and retained covers when the original digest changes', () => {
    const retain = vi.fn()
    const { result, rerender } = renderHook(
      ({ original }: { original: PreparedShareCard }) =>
        useShareCardFaceDraft(saved.scope, original, saved, retain),
      { initialProps: { original: card } }
    )
    expect(result.current.draft?.covers).toEqual(covers)
    act(() => result.current.update(covers))
    const replacement = { ...card, sha256: '2'.repeat(64) }
    act(() => result.current.compareSource(replacement.sha256))
    rerender({ original: replacement })
    expect(result.current.draft).toBeNull()
    expect(retain).toHaveBeenLastCalledWith(undefined)
  })

  it('blocks duplicate encoding and drops a result after a newer geometry revision', async () => {
    let release!: (value: CoveredShareCard) => void
    renderCovers.mockReturnValueOnce(
      new Promise<CoveredShareCard>((resolve) => {
        release = resolve
      })
    )
    const failed = vi.fn()
    const { result } = renderHook(() =>
      useShareCardFaceDraft(saved.scope, card, saved, undefined)
    )
    let work!: Promise<void>
    act(() => {
      work = result.current.review(owns, failed)
    })
    await waitFor(() => expect(renderCovers).toHaveBeenCalledOnce())
    await act(() => result.current.review(owns, failed))
    act(() => result.current.update([]))
    await act(async () => {
      release(covered)
      await work
    })
    expect(renderCovers).toHaveBeenCalledOnce()
    expect(result.current.draft).toMatchObject({ covers: [], status: 'editing' })
    expect(result.current.draft?.edited).toBeUndefined()
    expect(failed).not.toHaveBeenCalled()
  })

  it('ignores late renderer errors after access loss and retains an unapproved draft for recovery', async () => {
    let fail!: (error: Error) => void
    renderCovers.mockReturnValueOnce(
      new Promise<CoveredShareCard>((_, reject) => {
        fail = reject
      })
    )
    const onFailure = vi.fn()
    const { result } = renderHook(() =>
      useShareCardFaceDraft(saved.scope, card, saved, undefined)
    )
    let work!: Promise<void>
    act(() => {
      work = result.current.review(owns, onFailure)
    })
    await waitFor(() => expect(renderCovers).toHaveBeenCalledOnce())
    const request = renderCovers.mock.calls[0]?.[2]
    act(() => result.current.discard(true))
    await act(async () => {
      fail(new Error('render'))
      await work
    })
    expect(request?.aborted).toBe(true)
    expect(result.current.draft).toMatchObject({ covers, status: 'editing' })
    expect(result.current.draft?.edited).toBeUndefined()
    expect(onFailure).not.toHaveBeenCalled()
  })
})
