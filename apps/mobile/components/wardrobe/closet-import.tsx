import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ElementRef,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { Pressable, ScrollView, StyleSheet, Text as NativeText, View } from 'react-native'
import {
  ClosetImportCapture,
  createClosetImportClient,
  isClosetImportRowOpen,
  type ClosetImportRow,
  type ClosetImportState,
} from '@couture/api-client'
import type {
  ClosetImportSourceId,
  GarmentItemContract,
} from '@couture/api-client/contracts/http'
import { closetImportStrings } from '@couture/utils'
import { Text, createSchemeStyles } from '@/components/themed'
import { resolveMobileApiBaseUrl } from '@/src/lib/api-client'
import {
  prepareImportPhoto,
  releaseImagePickerCopy,
} from '@/src/lib/garment-capture-image'
import { resolveMobileAccessToken } from '@/src/lib/mobile-auth'
import {
  currentUploadSession,
  isUploadSessionCurrent,
  resolveUploadBearer,
  useUploadSessionChange,
} from '@/src/lib/upload-attempts'
import { FlatLayButton, FlatLayTagForm, focusNode } from './flat-lay-capture'

const importClient = createClosetImportClient(
  resolveMobileApiBaseUrl,
  async (session) =>
    (await resolveUploadBearer(session, resolveMobileAccessToken)) ?? null
)

type Callbacks = {
  onCommitted?: (garment: GarmentItemContract, accessToken: string) => void
  onComplete: () => void
}

/** The import draft of one capture sheet and the sources open to the signed-in member. */
export function useClosetImport(visible: boolean, callbacks: Callbacks) {
  const latest = useRef(callbacks)
  latest.current = callbacks
  const [state, setState] = useState<ClosetImportState>({ phase: 'closed', rows: [] })
  const [capture] = useState(
    () =>
      new ClosetImportCapture(
        {
          ...importClient,
          isCurrent: isUploadSessionCurrent,
          onCommitted: (garment, token) => latest.current.onCommitted?.(garment, token),
          onComplete: () => latest.current.onComplete(),
        },
        setState
      )
  )
  const [sourceId, setSourceId] = useState<ClosetImportSourceId | null>(null)
  const [account, setAccount] = useState(0)
  useEffect(() => () => capture.reset(false), [capture])
  useEffect(() => {
    if (!visible) capture.reset()
  }, [visible, capture])
  useUploadSessionChange(
    useCallback(() => {
      capture.reset()
      setSourceId(null)
      setAccount((count) => count + 1)
    }, [capture])
  )
  const wanted = visible && callbacks.onCommitted !== undefined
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

export function MobileClosetImportEntry({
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
    <FlatLayButton
      text={closetImportStrings(i18n.language).entry}
      testID="closet-import-entry"
      onPress={() => {
        onOpen()
        void capture.open(currentUploadSession(), sourceId)
      }}
    />
  )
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

function pieceImage({ preview, photo }: ClosetImportRow) {
  if (preview) return `data:image/webp;base64,${preview}`
  return photo && `data:image/jpeg;base64,${photo}`
}

function PieceImage({ image, label }: { image: string | null; label: string }) {
  const { i18n } = useTranslation()
  const themed = useThemedStyles()
  if (image) {
    return (
      <Image
        source={{ uri: image }}
        contentFit="contain"
        cachePolicy="none"
        accessible
        accessibilityLabel={label}
        style={[styles.preview, themed.preview]}
      />
    )
  }
  return (
    <View style={[styles.preview, styles.placeholder, themed.preview, themed.outline]}>
      <Text style={[styles.placeholderText, themed.soft]}>
        {closetImportStrings(i18n.language).noImage}
      </Text>
    </View>
  )
}

function PossibleMatches({ row }: { row: ClosetImportRow }) {
  const { i18n } = useTranslation()
  const themed = useThemedStyles()
  return (
    <View testID={`closet-import-match-${row.position}`} style={styles.match}>
      <Text style={themed.soft}>{closetImportStrings(i18n.language).match}</Text>
      <View style={styles.actions}>
        {row.possibleMatches.map(
          ({ id, imageAccess }) =>
            imageAccess && (
              <Image
                key={id}
                source={{ uri: imageAccess.url }}
                contentFit="contain"
                cachePolicy="none"
                style={[styles.matchImage, themed.preview]}
              />
            )
        )}
      </View>
    </View>
  )
}

function ImportRow({
  row,
  busy,
  capture,
  labelRef,
  onEdit,
  onRemove,
  onPickPhoto,
}: {
  row: ClosetImportRow
  busy: boolean
  capture: ClosetImportCapture
  labelRef: (node: ElementRef<typeof NativeText> | null) => void
  onEdit: () => void
  onRemove: () => void
  onPickPhoto: () => void
}) {
  const { t, i18n } = useTranslation()
  const themed = useThemedStyles()
  const copy = closetImportStrings(i18n.language)
  const { id, position, label, brand, colorFamily, tags, possibleMatches } = row
  const image = pieceImage(row)
  const open = isClosetImportRowOpen(row) && !busy
  const status = rowStatus(row, copy)
  const matched = possibleMatches.length > 0 && isClosetImportRowOpen(row)
  const details = [
    tags.category ? t(`wardrobe.tagging.options.category.${tags.category}`) : copy.unset,
    colorFamily && copy.color(colorFamily),
    brand,
  ].filter(Boolean)
  return (
    <View testID={`closet-import-row-${position}`} style={[styles.row, themed.outline]}>
      <PieceImage image={image} label={label} />
      <View style={styles.rowCopy}>
        {/* A native Text: the themed one forwards no ref, and focus can land on this label. */}
        <NativeText ref={labelRef} accessible style={[styles.label, themed.ink]}>
          {label}
        </NativeText>
        <Text style={themed.soft}>{details.join(' · ')}</Text>
        {matched && <PossibleMatches row={row} />}
        {status && (
          <Text
            testID={`closet-import-status-${position}`}
            accessibilityLiveRegion="polite"
            style={styles.label}
          >
            {status}
          </Text>
        )}
        {open && image && (
          <Pressable
            accessibilityRole="checkbox"
            aria-checked={row.selected}
            accessibilityLabel={copy.keep}
            accessibilityHint={matched ? `${label}. ${copy.match}` : label}
            testID={`closet-import-keep-${position}`}
            style={styles.keep}
            onPress={() => capture.setSelected(id, !row.selected)}
          >
            <View
              style={[styles.checkbox, themed.outline, row.selected && themed.inverse]}
            >
              {row.selected && <Text style={themed.onInverse}>✓</Text>}
            </View>
            <Text>{copy.keep}</Text>
          </Pressable>
        )}
        {open && (
          <View style={styles.actions}>
            {row.preview === null && (
              <FlatLayButton
                text={row.photo ? copy.changePhoto : copy.addPhoto}
                label={label}
                testID={`closet-import-photo-${position}`}
                onPress={onPickPhoto}
              />
            )}
            <FlatLayButton
              text={copy.edit}
              label={label}
              testID={`closet-import-edit-${position}`}
              onPress={onEdit}
            />
            <FlatLayButton
              text={copy.remove}
              label={label}
              testID={`closet-import-remove-${position}`}
              onPress={onRemove}
            />
          </View>
        )}
      </View>
    </View>
  )
}

export function MobileClosetImportReview({
  state,
  capture,
  onClose,
  title,
}: {
  state: ClosetImportState
  capture: ClosetImportCapture
  onClose: () => void
  title: RefObject<ElementRef<typeof NativeText> | null>
}) {
  const { t, i18n } = useTranslation()
  const copy = closetImportStrings(i18n.language)
  const themed = useThemedStyles()
  const { phase, rows, sourceKind } = state
  const [editingId, setEditingId] = useState<string | null>(null)
  const lastEdited = useRef<string | null>(null)
  const labels = useRef(new Map<string, ElementRef<typeof NativeText>>())
  const picking = useRef(false)
  const busy = phase === 'saving'
  const editing = busy ? undefined : rows.find(({ id }) => id === editingId)
  const isEditing = editing !== undefined

  const unfinished = useRef<string | undefined>(undefined)
  unfinished.current = rows.find(
    ({ status, failure }) =>
      status === 'unresolved' || status === 'failed' || failure !== undefined
  )?.id
  useEffect(() => {
    if (isEditing) return
    const target =
      lastEdited.current ?? (phase === 'retry' ? unfinished.current : undefined)
    lastEdited.current = null
    focusNode((target && labels.current.get(target)) || title.current)
  }, [isEditing, phase, title])

  const pickPhoto = async (id: string) => {
    if (picking.current) return
    picking.current = true
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
        allowsMultipleSelection: false,
      })
      const asset = result.assets?.[0]
      if (result.canceled || !asset) return
      // Row ids are unique to a draft, so a late photo finds nothing in another one.
      if (!capture.acceptsPhoto(id)) return releaseImagePickerCopy(asset.uri)
      await capture.addPhoto(id, () => prepareImportPhoto(asset))
    } catch {
      capture.rejectPhoto(id)
    } finally {
      picking.current = false
    }
  }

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
    <ScrollView testID="closet-import-review" contentContainerStyle={styles.review}>
      {phase === 'loading' ? (
        <Text accessibilityLiveRegion="polite">{copy.loading}</Text>
      ) : (
        <>
          <Text style={themed.soft}>
            {sourceKind ? `${copy.sources[sourceKind]}. ${copy.intro}` : copy.intro}
          </Text>
          {rows.map((row) => (
            <ImportRow
              key={row.id}
              row={row}
              busy={busy}
              capture={capture}
              labelRef={(node) => {
                if (node) labels.current.set(row.id, node)
                else labels.current.delete(row.id)
              }}
              onEdit={() => {
                lastEdited.current = row.id
                setEditingId(row.id)
              }}
              onRemove={() => {
                capture.remove(row.id)
                focusNode(title.current)
              }}
              onPickPhoto={() => void pickPhoto(row.id)}
            />
          ))}
        </>
      )}
      <View style={styles.actions}>
        {!finished && (
          <FlatLayButton
            text={t('wardrobe.detail.cancel')}
            testID="closet-import-cancel"
            onPress={onClose}
          />
        )}
        {finished ? (
          <FlatLayButton
            primary
            text={t('wardrobe.detail.done')}
            testID="closet-import-done"
            onPress={onClose}
          />
        ) : (
          phase !== 'loading' && (
            <FlatLayButton
              primary
              disabled={busy || pending === 0 || capture.isPreparing}
              text={
                busy ? copy.saving : phase === 'retry' ? copy.retry : copy.add(pending)
              }
              testID="closet-import-save"
              onPress={() => void capture.save()}
            />
          )
        )}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  review: { gap: 12, paddingBottom: 16 },
  row: { flexDirection: 'row', gap: 12, padding: 12, borderWidth: 1, borderRadius: 12 },
  preview: { width: 96, height: 96, borderRadius: 8 },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  placeholderText: { textAlign: 'center' },
  rowCopy: { flex: 1, gap: 4 },
  label: { fontWeight: '600' },
  match: { gap: 4 },
  matchImage: { width: 48, height: 48, borderRadius: 8 },
  keep: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center' },
  checkbox: {
    width: 22,
    height: 22,
    borderWidth: 1,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})

const useThemedStyles = createSchemeStyles((colors) => ({
  outline: { borderColor: colors.lineStrong },
  inverse: { backgroundColor: colors.inverse, borderColor: colors.inverse },
  onInverse: { color: colors.onInverse },
  preview: { backgroundColor: colors.cardMuted },
  ink: { color: colors.ink },
  soft: { color: colors.inkSoft },
}))
