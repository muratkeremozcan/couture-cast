'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ClosetImportCapture,
  createClosetImportClient,
  isClosetImportRowOpen,
  type ClosetImportRow,
  type ClosetImportState,
} from '@couture/api-client'
import {
  CLOSET_IMPORT_MAX_PHOTO_BYTES,
  type ClosetImportSourceId,
  type GarmentItemContract,
} from '@couture/api-client/contracts/http'
import { closetImportStrings } from '@couture/utils'
import { resolveWebApiBaseUrl } from '../../lib/api-client'
import { readStorage, WEB_ACCESS_TOKEN_STORAGE_KEY } from '../../lib/browser-persistence'
import {
  currentUploadSession,
  isUploadSessionCurrent,
  resolveUploadBearer,
  useUploadSessionChange,
} from '../../lib/upload-attempts'
import { prepareGarmentImage } from '../../lib/wardrobe'
import { FlatLayTagForm } from './flat-lay-capture'

/** Tried in order until the photo fits the upload limit; detailed fabric compresses badly. */
const PHOTO_EDGES = [1024, 768, 512]
const PHOTO_SOURCE_BYTES = 10 * 1024 * 1024

const secondary =
  'min-h-11 rounded-lg border border-line-strong px-3 text-sm font-semibold text-ink disabled:opacity-60'
const primary =
  'min-h-11 rounded-lg bg-inverse px-4 text-sm font-semibold text-on-inverse disabled:opacity-60'

const importClient = createClosetImportClient(resolveWebApiBaseUrl, (session) =>
  resolveUploadBearer(
    session,
    () => readStorage('session', WEB_ACCESS_TOKEN_STORAGE_KEY)?.trim() ?? null
  )
)

type Callbacks = {
  onCommitted?: (garment: GarmentItemContract) => void
  onComplete: () => void
}

/** The import draft of one capture sheet and the sources open to the signed-in member. */
export function useClosetImport(isOpen: boolean, callbacks: Callbacks) {
  const latest = useRef(callbacks)
  latest.current = callbacks
  const [state, setState] = useState<ClosetImportState>({ phase: 'closed', rows: [] })
  const [capture] = useState(
    () =>
      new ClosetImportCapture(
        {
          ...importClient,
          isCurrent: isUploadSessionCurrent,
          onCommitted: (garment) => latest.current.onCommitted?.(garment),
          onComplete: () => latest.current.onComplete(),
        },
        setState
      )
  )
  const [sourceId, setSourceId] = useState<ClosetImportSourceId | null>(null)
  const [account, setAccount] = useState(0)
  useEffect(() => () => capture.reset(false), [capture])
  useUploadSessionChange(
    useCallback(() => {
      capture.reset()
      setSourceId(null)
      setAccount((count) => count + 1)
    }, [capture])
  )
  const wanted = isOpen && callbacks.onCommitted !== undefined
  useEffect(() => {
    if (!wanted) return
    const ticket = { session: currentUploadSession(), abort: new AbortController() }
    void importClient
      .sources(ticket)
      .then((sources) => {
        if (!ticket.abort.signal.aborted && isUploadSessionCurrent(ticket.session))
          setSourceId(sources[0]?.id ?? null)
      })
      // Without an answer there is no entry; every other way to add a garment still works.
      .catch(() => undefined)
    return () => {
      ticket.abort.abort()
      setSourceId(null)
    }
  }, [wanted, account])
  return { state, capture, sourceId }
}

export function ClosetImportEntry({
  capture,
  sourceId,
  onOpen,
}: {
  capture: ClosetImportCapture
  sourceId: ClosetImportSourceId | null
  onOpen: () => void
}) {
  const { i18n } = useTranslation()
  if (!sourceId) return null
  return (
    <button
      type="button"
      className={secondary}
      data-testid="closet-import-entry"
      onClick={() => {
        onOpen()
        void capture.open(currentUploadSession(), sourceId)
      }}
    >
      {closetImportStrings(i18n.language).entry}
    </button>
  )
}

/** The picked photo as bounded base64 without its metadata. Throws when it cannot be used. */
async function readPhoto(file: File) {
  if (file.size === 0 || file.size > PHOTO_SOURCE_BYTES) throw new Error('Invalid photo')
  const original = URL.createObjectURL(file)
  try {
    let blob: Blob | undefined
    for (const edge of PHOTO_EDGES) {
      blob = (await prepareGarmentImage(original, '1:1', false, 'compact', edge)).blob
      if (blob.size <= CLOSET_IMPORT_MAX_PHOTO_BYTES) break
    }
    if (!blob || blob.size > CLOSET_IMPORT_MAX_PHOTO_BYTES)
      throw new Error('Photo is too large')
    const photo = blob
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onerror = () => reject(new Error('Unreadable photo'))
      reader.onload = () => {
        const url = typeof reader.result === 'string' ? reader.result : ''
        resolve(url.slice(url.indexOf(',') + 1))
      }
      reader.readAsDataURL(photo)
    })
  } finally {
    URL.revokeObjectURL(original)
  }
}

function rowStatus(
  { status, failure, preparing }: ClosetImportRow,
  copy: ReturnType<typeof closetImportStrings>
) {
  if (preparing) return copy.preparing
  if (status === 'sending') return copy.saving
  if (status === 'saved') return copy.saved
  if (status === 'unresolved') return copy.unresolved
  if (failure === 'IMPORT_PHOTO_INVALID') return copy.photoInvalid
  if (status === 'failed')
    return failure === 'IMPORT_SAVE_FAILED' ? copy.failed : copy.finalFailure
  return null
}

function ImportRow({
  row,
  busy,
  capture,
  onEdit,
  onRemove,
  onPickPhoto,
}: {
  row: ClosetImportRow
  busy: boolean
  capture: ClosetImportCapture
  onEdit: () => void
  onRemove: () => void
  onPickPhoto: () => void
}) {
  const { t, i18n } = useTranslation()
  const copy = closetImportStrings(i18n.language)
  const { id, position, label, brand, colorFamily, tags, possibleMatches } = row
  const labelId = `closet-import-label-${id}`
  const matchId = `closet-import-match-${id}`
  const image = row.preview
    ? `data:image/webp;base64,${row.preview}`
    : row.photo && `data:image/jpeg;base64,${row.photo}`
  const open = isClosetImportRowOpen(row) && !busy
  const status = rowStatus(row, copy)
  const matched = possibleMatches.length > 0 && isClosetImportRowOpen(row)
  const details = [
    tags.category ? t(`wardrobe.tagEditor.category.${tags.category}`) : copy.unset,
    colorFamily && copy.color(colorFamily),
    brand,
  ].filter(Boolean)
  return (
    <li
      id={`closet-import-row-${id}`}
      tabIndex={-1}
      aria-labelledby={labelId}
      data-testid={`closet-import-row-${position}`}
      className="flex gap-3 rounded-lg border border-line bg-page p-3"
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt={label}
          className="size-24 shrink-0 rounded-md bg-card-muted object-contain"
        />
      ) : (
        <div className="flex size-24 shrink-0 items-center justify-center rounded-md border border-dashed border-line-strong bg-card-muted p-2 text-center text-xs text-ink-soft">
          {copy.noImage}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p id={labelId} className="break-words text-sm font-semibold text-ink">
          {label}
        </p>
        <p className="break-words text-sm text-ink-soft">{details.join(' · ')}</p>
        {matched && (
          <div data-testid={`closet-import-match-${position}`}>
            <p id={matchId} className="text-sm text-ink-soft">
              {copy.match}
            </p>
            <div className="mt-1 flex gap-1">
              {possibleMatches.map(
                ({ id: garmentId, imageAccess }) =>
                  imageAccess && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={garmentId}
                      src={imageAccess.url}
                      alt=""
                      className="size-12 rounded-md bg-card-muted object-contain"
                    />
                  )
              )}
            </div>
          </div>
        )}
        {status && (
          <p
            role="status"
            data-testid={`closet-import-status-${position}`}
            className="text-sm font-semibold text-ink"
          >
            {status}
          </p>
        )}
        {open && (
          <>
            {image && (
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  data-testid={`closet-import-keep-${position}`}
                  aria-describedby={matched ? `${labelId} ${matchId}` : labelId}
                  checked={row.selected}
                  onChange={(event) =>
                    capture.setSelected(id, event.currentTarget.checked)
                  }
                  className="size-5 min-h-0 min-w-0 shrink-0 accent-ink"
                />
                {copy.keep}
              </label>
            )}
            <div className="flex flex-wrap gap-1">
              {row.preview === null && (
                <button
                  type="button"
                  id={`closet-import-photo-${id}`}
                  data-testid={`closet-import-photo-${position}`}
                  aria-describedby={labelId}
                  className={secondary}
                  onClick={onPickPhoto}
                >
                  {row.photo ? copy.changePhoto : copy.addPhoto}
                </button>
              )}
              <button
                type="button"
                id={`closet-import-edit-${id}`}
                data-testid={`closet-import-edit-${position}`}
                aria-describedby={labelId}
                className={secondary}
                onClick={onEdit}
              >
                {copy.edit}
              </button>
              <button
                type="button"
                data-testid={`closet-import-remove-${position}`}
                aria-describedby={labelId}
                className={secondary}
                onClick={onRemove}
              >
                {copy.remove}
              </button>
            </div>
          </>
        )}
      </div>
    </li>
  )
}

export function ClosetImportReviewList({
  state,
  capture,
  onClose,
}: {
  state: ClosetImportState
  capture: ClosetImportCapture
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const copy = closetImportStrings(i18n.language)
  const { phase, rows, sourceKind } = state
  const container = useRef<HTMLDivElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const photoRow = useRef<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const lastEdited = useRef<string | null>(null)
  const busy = phase === 'saving'
  const editing = busy ? undefined : rows.find(({ id }) => id === editingId)
  const isEditing = editing !== undefined

  const unfinished = useRef<string | undefined>(undefined)
  unfinished.current = rows.find(
    ({ status, failure }) =>
      status === 'unresolved' || status === 'failed' || failure !== undefined
  )?.id
  useLayoutEffect(() => {
    if (isEditing) return
    const edited = lastEdited.current
    lastEdited.current = null
    const target = edited
      ? document.getElementById(`closet-import-edit-${edited}`)
      : phase === 'retry' && unfinished.current
        ? document.getElementById(`closet-import-row-${unfinished.current}`)
        : null
    ;(target ?? container.current)?.focus()
  }, [isEditing, phase])

  if (editing) {
    return (
      <FlatLayTagForm
        initial={editing.tags}
        onDone={(tags) => {
          capture.setTags(editing.id, tags)
          setEditingId(null)
        }}
        onCancel={() => setEditingId(null)}
      />
    )
  }

  const pending = capture.pendingCount
  const finished = phase === 'retry' && pending === 0
  return (
    <div
      ref={container}
      tabIndex={-1}
      data-testid="closet-import-review"
      className="mt-4 flex flex-col gap-4"
    >
      {phase === 'loading' ? (
        <p role="status">{copy.loading}</p>
      ) : (
        <>
          <p className="text-sm text-ink-soft">
            {sourceKind && `${copy.sources[sourceKind]}. `}
            {copy.intro}
          </p>
          <ul role="list" className="flex flex-col gap-3">
            {rows.map((row) => (
              <ImportRow
                key={row.id}
                row={row}
                busy={busy}
                capture={capture}
                onEdit={() => {
                  lastEdited.current = row.id
                  setEditingId(row.id)
                }}
                onRemove={() => {
                  capture.remove(row.id)
                  container.current?.focus()
                }}
                onPickPhoto={() => {
                  photoRow.current = row.id
                  photoInput.current?.click()
                }}
              />
            ))}
          </ul>
          <input
            ref={photoInput}
            data-testid="closet-import-photo-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              const id = photoRow.current
              photoRow.current = null
              if (file && id) void capture.addPhoto(id, () => readPhoto(file))
            }}
          />
        </>
      )}
      <div className="flex justify-end gap-2">
        {!finished && (
          <button
            type="button"
            data-testid="closet-import-cancel"
            className={secondary}
            onClick={onClose}
          >
            {t('wardrobe.capture.cancel')}
          </button>
        )}
        {finished ? (
          <button
            type="button"
            data-testid="closet-import-done"
            className={primary}
            onClick={onClose}
          >
            {t('wardrobe.capture.done')}
          </button>
        ) : (
          phase !== 'loading' && (
            <button
              type="button"
              data-testid="closet-import-save"
              className={primary}
              disabled={busy || pending === 0 || capture.isPreparing}
              onClick={() => void capture.save()}
            >
              {busy ? copy.saving : phase === 'retry' ? copy.retry : copy.add(pending)}
            </button>
          )
        )}
      </div>
    </div>
  )
}
