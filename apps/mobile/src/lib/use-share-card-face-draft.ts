import { useRef, useState } from 'react'
import type { PreparedShareCard } from '@couture/api-client'
import type { CoveredShareCard, FaceCover } from './share-card-face-cover'

type FaceDraft = {
  scope: string
  originalSha256: string
  covers: readonly FaceCover[]
  status: 'editing' | 'rendering' | 'failed' | 'reviewed'
  edited?: CoveredShareCard
}

export function useShareCardFaceDraft(
  scope: string,
  original: PreparedShareCard | undefined
) {
  const [state, setState] = useState<FaceDraft | null>(null)
  const revision = useRef(0)
  const work = useRef<AbortController | null>(null)
  const draft =
    state?.scope === scope && state.originalSha256 === original?.sha256 ? state : null
  const abort = () => work.current?.abort()
  const discard = (keepCovers: boolean) => {
    abort()
    revision.current++
    setState((previous) =>
      keepCovers && previous
        ? { ...previous, status: 'editing', edited: undefined }
        : null
    )
  }
  const update = (covers: readonly FaceCover[]) => {
    if (!original) return
    revision.current++
    setState({ scope, originalSha256: original.sha256, covers, status: 'editing' })
  }
  const fail = () => {
    if (draft) setState({ ...draft, status: 'failed', edited: undefined })
  }
  const review = async (ownsPreview: () => boolean, onFailure: () => void) => {
    if (!original || !draft?.covers.length || !ownsPreview()) return
    if (work.current && !work.current.signal.aborted) return
    const controller = new AbortController()
    work.current = controller
    const request = ++revision.current
    const isCurrent = () =>
      !controller.signal.aborted && revision.current === request && ownsPreview()
    setState({ ...draft, status: 'rendering', edited: undefined })
    try {
      const { coverShareCardFaces } = await import('./share-card-face-privacy.js')
      if (!isCurrent()) return
      const edited = await coverShareCardFaces(original, draft.covers, controller.signal)
      if (isCurrent()) setState({ ...draft, status: 'reviewed', edited })
    } catch {
      if (isCurrent()) {
        fail()
        onFailure()
      }
    } finally {
      if (work.current === controller) work.current = null
    }
  }
  return { draft, revision, abort, discard, update, fail, review }
}
