// Story CC-9.1 owner: Style my closet on native. The member's request becomes editable
// constraints on this device, and the shared rules pick looks from the closet read here. The
// request text stays in this component; only the chosen pieces reach the saved look.
// Learning path Step 127: Style my closet from a plain request.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-127-style-my-closet-from-a-plain-request
import { withRequestDeadline } from '@couture/api-client'
import {
  resolveSupportedLocale,
  ritualResponseSchema,
} from '@couture/api-client/contracts/http'
import {
  addClosetTerm,
  buildClosetSavedLookInput,
  clearClosetPiece,
  CLOSET_OCCASIONS,
  CLOSET_PERIODS,
  CLOSET_REQUEST_MAX_LENGTH,
  CLOSET_TERM_GROUPS,
  CLOSET_WEATHER_KEYS,
  closetDayOptions,
  closetForecast,
  closetIssueTerms,
  closetIssueText,
  closetLookTitle,
  closetMissingText,
  closetNoticeText,
  closetOccasionLabel,
  closetPieceName,
  closetRequestTextSupported,
  closetResultSummary,
  closetSwapOptions,
  closetTermKey,
  closetTermOptions,
  closetTermText,
  closetWeatherLabel,
  createIdempotencyKey,
  editClosetConstraints,
  editedClosetLooks,
  emptyClosetConstraints,
  formatClosetString,
  formatSampleTemperature,
  getClosetStylingStrings,
  getGuestPreviewStrings,
  isClosetLookCurrent,
  nextStylePiecePhotoExpiry,
  parseClosetRequest,
  pickClosetPiece,
  removeClosetTerm,
  scheduleStylePiecePhotoExpiry,
  styleCloset,
  swapClosetPiece,
  todayLocalDate,
  type ClosetConstraints,
  type ClosetForecastSource,
  type ClosetInventoryItem,
  type ClosetLook,
  type ClosetLookEdits,
  type ClosetPiece,
  type ClosetStyleInput,
  type ClosetTerm,
  type ClosetTermGroup,
  type ClosetWeatherChoice,
  type ClosetWeatherUsed,
  type SampleGarmentCategory,
} from '@couture/utils'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  AccessibilityInfo,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import {
  EdgeToEdgeModal,
  LayerSwipeHandle,
  useModalInsets,
} from '@/components/edge-to-edge-modal'
import { useHeroPalette } from '@/components/hero/hero-theme'
import { SaveActionButton, SaveFeedbackProvider } from '@/components/save-feedback'
import { safeFindNodeHandle } from '@/src/lib/accessibility-focus'
import { createMobileApiClient } from '@/src/lib/api-client'
import { useNativeDisplayPreferences } from '@/src/lib/display-preferences'
import {
  mobileApplicationUserId,
  mobileIdentityEpoch,
  resolveMobileAccessToken,
} from '@/src/lib/mobile-auth'
import {
  createSavedLookFromMobile,
  deleteSavedLookFromMobile,
  formatSavedLookIfMatch,
  MobileSavedLookRequestError,
  notifyMobileSavedLooksChanged,
} from '@/src/lib/saved-looks'
import { listGarmentsFromMobile } from '@/src/lib/wardrobe'
import {
  ChoiceGroup,
  PreviewButton,
  SampleGarmentArt,
  type PreviewPalette,
} from '../preview/guest-preview-parts'
import { savedLookRoute } from './looks-routes'

type Closet = readonly ClosetInventoryItem[]
type Member = { owner: string; epoch: number }
type Shared = { locale: string; palette: PreviewPalette }

const ART_SIZE = 44

const deviceToday = () =>
  todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')

const isMember = ({ owner, epoch }: Member) =>
  mobileApplicationUserId() === owner && mobileIdentityEpoch() === epoch

function focusElement(element: ComponentRef<typeof View> | null) {
  if (!element) return
  if (Platform.OS === 'web') {
    element.focus()
    return
  }
  const node = safeFindNodeHandle(element)
  if (node != null) AccessibilityInfo.setAccessibilityFocus(node)
}

/** Aborts with the component and answers whether the same member still holds the session. */
function useMemberSignal({ owner, epoch }: Member) {
  const controller = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    const current = new AbortController()
    controller.current = current
    return () => current.abort()
  }, [])
  const isLive = useCallback(
    () => controller.current?.signal.aborted === false && isMember({ owner, epoch }),
    [epoch, owner]
  )
  return { isLive, signal: () => controller.current?.signal }
}

export function StyleClosetEntry({ owner, epoch }: Member) {
  const { i18n } = useTranslation()
  const palette = useHeroPalette()
  const insets = useModalInsets()
  const [open, setOpen] = useState(false)
  const invoker = useRef<ComponentRef<typeof Pressable> | null>(null)
  const locale = i18n.language
  const { title } = getClosetStylingStrings(locale)
  const close = () => setOpen(false)
  return (
    <>
      <PreviewButton
        label={title}
        testID="style-closet-open"
        palette={palette}
        buttonRef={invoker}
        onPress={() => setOpen(true)}
      />
      <EdgeToEdgeModal
        visible={open}
        transparent={false}
        animationType="slide"
        returnFocusRef={invoker}
        onRequestClose={close}
      >
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={close}
          testID="style-closet-panel"
          style={[
            styles.fill,
            {
              backgroundColor: palette.page,
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
            },
          ]}
        >
          <LayerSwipeHandle style={styles.header}>
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: palette.ink }]}
            >
              {title}
            </Text>
            <PreviewButton
              label={getGuestPreviewStrings(locale).chrome.close}
              testID="style-closet-close"
              palette={palette}
              onPress={close}
            />
          </LayerSwipeHandle>
          <SaveFeedbackProvider inline renderOfflineLine>
            <StyleClosetBody
              owner={owner}
              epoch={epoch}
              locale={locale}
              palette={palette}
              onView={(savedLookId) => {
                // The panel closes first, so the look's screen is not pushed under its layer.
                close()
                requestAnimationFrame(() => router.push(savedLookRoute(savedLookId)))
              }}
            />
          </SaveFeedbackProvider>
        </View>
      </EdgeToEdgeModal>
    </>
  )
}

/** The member's closet and forecast. Both reads drop their answer once the session moves on. */
function useClosetSource(member: Member, locale: string) {
  const { owner, epoch } = member
  const [closet, setCloset] = useState<Closet | null>(null)
  const [failed, setFailed] = useState(false)
  const [forecast, setForecast] = useState<ClosetForecastSource | null>()
  const reads = useRef(0)
  /** The newest read that answered, so an older one never replaces or stands in for it. */
  const answered = useRef<{ read: number; items: Closet } | null>(null)
  const { isLive, signal } = useMemberSignal({ owner, epoch })
  const signalRef = useRef(signal)
  signalRef.current = signal

  const readCloset = useCallback(async (): Promise<Closet | null> => {
    const read = ++reads.current
    const token = await resolveMobileAccessToken()
    if (!isLive()) return null
    if (!token) throw new Error('Closet session is unavailable.')
    const items = await listGarmentsFromMobile(token, signalRef.current())
    if (!isLive()) return null
    if (answered.current && answered.current.read > read) return answered.current.items
    answered.current = { read, items }
    setCloset(items)
    setFailed(false)
    return items
  }, [isLive])

  const reload = useCallback(() => {
    setFailed(false)
    const pending = readCloset()
    const read = reads.current
    pending.catch(() => {
      // A superseded read says nothing about the one that replaced it.
      if (read === reads.current && isLive()) setFailed(true)
    })
  }, [isLive, readCloset])

  useEffect(() => {
    reload()
    const request = new AbortController()
    const readForecast = async () => {
      const accessToken = await resolveMobileAccessToken()
      if (!accessToken || request.signal.aborted) return null
      const api = createMobileApiClient({ accessToken })
      const response = await withRequestDeadline(15_000, [request.signal], (deadline) =>
        api.apiV1RitualGet(
          { locale: resolveSupportedLocale(locale) ?? 'en-US' },
          { signal: deadline }
        )
      )
      return ritualResponseSchema.parse(response).data.weather
    }
    const settle = (source: ClosetForecastSource | null) => {
      if (!request.signal.aborted && isLive()) setForecast(source)
    }
    // No city, no consent or a failed read all mean the same here: no forecast.
    void readForecast().then(settle, () => settle(null))
    return () => request.abort()
  }, [isLive, locale, reload])

  // Signed photo addresses expire; a fresh closet read signs them again.
  const expiry = closet ? nextStylePiecePhotoExpiry(closet, Date.now()) : Infinity
  useEffect(() => scheduleStylePiecePhotoExpiry(expiry, reload), [expiry, reload])

  return { closet, failed, forecast, readCloset, reload }
}

function PieceArt({ piece, palette }: { piece: ClosetPiece; palette: PreviewPalette }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  if (piece.kind === 'catalog')
    return <SampleGarmentArt garment={piece.garment} size={ART_SIZE - 12} />
  const url = piece.photo?.url
  return url && url !== failedUrl ? (
    <Image
      source={{ uri: url }}
      cachePolicy="none"
      contentFit="cover"
      accessible={false}
      style={styles.art}
      onError={() => setFailedUrl(url)}
    />
  ) : (
    <View
      testID="style-closet-photo-placeholder"
      style={[styles.art, styles.placeholder, { borderColor: palette.lineStrong }]}
    />
  )
}

function PieceButtons({
  pieces,
  testID,
  locale,
  palette,
  onPick,
}: Shared & {
  pieces: readonly ClosetPiece[]
  testID: string
  onPick: (id: string) => void
}) {
  const labels = getClosetStylingStrings(locale)
  return (
    <View style={styles.group}>
      {pieces.map((piece) => (
        <PreviewButton
          key={piece.id}
          testID={`${testID}-${piece.id}`}
          label={`${closetPieceName(piece, locale)} · ${piece.kind === 'garment' ? labels.owned : labels.example}`}
          leading={<PieceArt piece={piece} palette={palette} />}
          palette={palette}
          onPress={() => onPick(piece.id)}
        />
      ))}
    </View>
  )
}

type Editing = Shared & {
  constraints: ClosetConstraints
  onChange: (next: ClosetConstraints) => void
}

function TermGroup({
  group,
  constraints,
  locale,
  palette,
  onChange,
}: Editing & { group: ClosetTermGroup }) {
  const labels = getClosetStylingStrings(locale)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<ComponentRef<typeof Pressable> | null>(null)
  return (
    <View testID={`style-closet-${group}`} style={styles.group}>
      <Text style={[styles.label, { color: palette.ink }]}>{labels[group]}</Text>
      <View style={styles.wrap}>
        {constraints[group].map((term) => {
          const name = closetTermText(term, locale)
          return (
            <PreviewButton
              key={closetTermKey(term)}
              testID={`style-closet-${group}-term`}
              label={`${name} ×`}
              accessibilityLabel={formatClosetString(labels.remove, { item: name })}
              palette={palette}
              onPress={() => {
                onChange(removeClosetTerm(constraints, group, term))
                focusElement(addButton.current)
              }}
            />
          )
        })}
        <PreviewButton
          buttonRef={addButton}
          testID={`style-closet-${group}-add`}
          label={labels.add}
          accessibilityLabel={`${labels[group]}: ${labels.add}`}
          expanded={adding}
          palette={palette}
          onPress={() => setAdding((current) => !current)}
        />
      </View>
      {adding && (
        <View style={styles.wrap}>
          {closetTermOptions(constraints, group, locale).map(
            ({ key, label, term, narrows }) => (
              <PreviewButton
                key={key}
                testID={`style-closet-${group}-option-${key}`}
                label={label}
                palette={palette}
                onPress={() => {
                  onChange(addClosetTerm(constraints, group, term, narrows))
                  setAdding(false)
                  focusElement(addButton.current)
                }}
              />
            )
          )}
        </View>
      )}
    </View>
  )
}

function Controls({
  constraints,
  today,
  locale,
  palette,
  onChange,
}: Editing & { today: string }) {
  const labels = getClosetStylingStrings(locale)
  const edit = (change: Partial<ClosetConstraints>) =>
    onChange(editClosetConstraints(constraints, change))
  const weatherOptions: { value: ClosetWeatherChoice; label: string }[] = [
    { value: 'forecast', label: labels.weatherForecast },
    ...CLOSET_WEATHER_KEYS.map((value) => ({
      value,
      label: closetWeatherLabel(value, locale),
    })),
    { value: 'unchecked', label: labels.weatherUnchecked },
  ]
  return (
    <View testID="style-closet-controls" style={styles.section}>
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.ink }]}>
        {labels.controls}
      </Text>
      <ChoiceGroup
        legend={labels.occasion}
        testID="style-closet-occasion"
        value={constraints.occasion ?? 'any'}
        options={[
          { value: 'any' as const, label: labels.anyOccasion },
          ...CLOSET_OCCASIONS.map((value) => ({
            value,
            label: closetOccasionLabel(value, locale),
          })),
        ]}
        onChange={(value) => edit({ occasion: value === 'any' ? null : value })}
        palette={palette}
      />
      <ChoiceGroup
        legend={labels.day}
        testID="style-closet-day"
        value={constraints.date}
        options={closetDayOptions(today, constraints.date, locale)}
        onChange={(date) => edit({ date })}
        palette={palette}
      />
      <ChoiceGroup
        legend={labels.period}
        testID="style-closet-period"
        value={constraints.period ?? 'any'}
        options={[
          { value: 'any' as const, label: labels.anyTime },
          ...CLOSET_PERIODS.map((value) => ({ value, label: labels.periods[value] })),
        ]}
        onChange={(value) => edit({ period: value === 'any' ? null : value })}
        palette={palette}
      />
      <ChoiceGroup
        legend={labels.weather}
        testID="style-closet-weather"
        value={constraints.weather}
        options={weatherOptions}
        onChange={(weather) => edit({ weather })}
        palette={palette}
      />
      {CLOSET_TERM_GROUPS.map((group) => (
        <TermGroup
          key={group}
          group={group}
          constraints={constraints}
          locale={locale}
          palette={palette}
          onChange={onChange}
        />
      ))}
      <Pressable
        testID="style-closet-catalog"
        accessibilityRole="checkbox"
        accessibilityLabel={labels.allowCatalog}
        accessibilityState={{ checked: constraints.allowCatalog }}
        aria-checked={constraints.allowCatalog}
        onPress={() => edit({ allowCatalog: !constraints.allowCatalog })}
        style={styles.checkRow}
      >
        <View
          style={[
            styles.check,
            { borderColor: palette.lineStrong },
            constraints.allowCatalog && { backgroundColor: palette.inverse },
          ]}
        >
          {constraints.allowCatalog && (
            <Text style={{ color: palette.onInverse }}>✓</Text>
          )}
        </View>
        <Text style={[styles.label, styles.fillText, { color: palette.ink }]}>
          {labels.allowCatalog}
        </Text>
      </Pressable>
    </View>
  )
}

function Notice({
  testID,
  palette,
  children,
}: {
  testID: string
  palette: PreviewPalette
  children: ReactNode
}) {
  return (
    <View testID={testID} style={[styles.card, { borderColor: palette.lineStrong }]}>
      {children}
    </View>
  )
}

function HeldOut({
  text,
  pieces,
  locale,
  palette,
  onPick,
}: Shared & {
  text: string
  pieces: readonly ClosetPiece[]
  onPick: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <PreviewButton
        label={text}
        testID="style-closet-held-out"
        expanded={open}
        palette={palette}
        onPress={() => setOpen((current) => !current)}
      />
      {open && (
        <PieceButtons
          pieces={pieces}
          testID="style-closet-clear"
          locale={locale}
          palette={palette}
          onPick={onPick}
        />
      )}
    </>
  )
}

function Questions({
  result,
  constraints,
  locale,
  palette,
  onAnswer,
}: Omit<Editing, 'onChange'> & {
  result: ReturnType<typeof styleCloset>
  /** Applies an answer and returns focus to the results, since its button goes away. */
  onAnswer: (next: ClosetConstraints) => void
}) {
  const labels = getClosetStylingStrings(locale)
  const text = { color: palette.ink }
  const dropButton = (group: ClosetTermGroup, term: ClosetTerm) => (
    <PreviewButton
      key={`${group}-${closetTermKey(term)}`}
      testID={`style-closet-drop-${group}`}
      label={formatClosetString(labels.remove, {
        item: `${labels[group]}: ${closetTermText(term, locale)}`,
      })}
      palette={palette}
      onPress={() => onAnswer(removeClosetTerm(constraints, group, term))}
    />
  )
  return (
    <>
      {constraints.unrecognized.length > 0 && (
        <Text testID="style-closet-unused" style={{ color: palette.inkMuted }}>
          {formatClosetString(labels.unused, {
            words: constraints.unrecognized.join(', '),
          })}
        </Text>
      )}
      {result.issues.map((issue, index) => (
        <Notice
          key={`${issue.kind}-${index}`}
          testID={`style-closet-issue-${issue.kind}`}
          palette={palette}
        >
          <Text style={text}>{closetIssueText(issue, locale)}</Text>
          {issue.kind === 'choose' && (
            <PieceButtons
              pieces={issue.candidates}
              testID="style-closet-choose"
              locale={locale}
              palette={palette}
              onPick={(id) => onAnswer(pickClosetPiece(constraints, issue.term, id))}
            />
          )}
          {closetIssueTerms(issue).map(({ group, term }) => dropButton(group, term))}
        </Notice>
      ))}
      {result.notices.map((notice, index) => (
        <Notice
          key={`${notice.kind}-${index}`}
          testID={`style-closet-notice-${notice.kind}`}
          palette={palette}
        >
          {notice.kind === 'held-out' ? (
            <HeldOut
              text={closetNoticeText(notice, locale)}
              pieces={notice.pieces}
              locale={locale}
              palette={palette}
              onPick={(id) => onAnswer(clearClosetPiece(constraints, notice.term, id))}
            />
          ) : (
            <Text style={text}>{closetNoticeText(notice, locale)}</Text>
          )}
          {notice.kind === 'slot-excluded' &&
            notice.terms.map((term) => dropButton('exclude', term))}
        </Notice>
      ))}
    </>
  )
}

type CardProps = Shared &
  Member & {
    look: ClosetLook
    number: number
    input: ClosetStyleInput
    weather: ClosetWeatherUsed
    onSwap: (next: ClosetLook) => void
    /** Reads the closet again and answers whether this look may still be saved. */
    onVerify: (look: ClosetLook) => Promise<boolean>
    onView: (savedLookId: string) => void
  }

type SaveAttempt = { key: string; receipt?: { id: string; revision: number } }

/** Save and Undo for one look, through the same saved-look routes as every other look. */
function useClosetLookSave({
  look,
  input,
  weather,
  owner,
  epoch,
  locale,
  onVerify,
}: CardProps) {
  const { isLive, signal } = useMemberSignal({ owner, epoch })
  /** One attempt per payload, so a look saved again after a swap keeps its key. */
  const attempts = useRef(new Map<string, SaveAttempt>())
  const payload = buildClosetSavedLookInput(
    look,
    weather,
    closetLookTitle(input.constraints.occasion, locale)
  )
  const body = JSON.stringify(payload)
  /** Counts what the card has shown, so swapping away and back still ends a pending save. */
  const shown = useRef(0)
  useLayoutEffect(() => {
    shown.current += 1
  }, [body])

  const save = async () => {
    const started = shown.current
    if (!payload || !(await onVerify(look))) return false
    const accessToken = await resolveMobileAccessToken()
    // A piece swapped during the check leaves this look off the screen, so it is not saved.
    if (!accessToken || !isLive() || shown.current !== started) return false
    const current = attempts.current.get(body) ?? { key: createIdempotencyKey() }
    attempts.current.set(body, current)
    const alreadySaved = Boolean(current.receipt)
    try {
      const { id, revision } = await createSavedLookFromMobile(payload, {
        accessToken,
        idempotencyKey: current.key,
        signal: signal(),
      })
      if (!isLive()) return false
      current.receipt = { id, revision }
    } catch (error) {
      if (error instanceof MobileSavedLookRequestError && error.status === 409)
        attempts.current.delete(body)
      throw error
    }
    notifyMobileSavedLooksChanged(owner)
    return { saved: true, undoable: !alreadySaved }
  }

  const undo = async () => {
    const receipt = attempts.current.get(body)?.receipt
    if (!receipt) return false
    const accessToken = await resolveMobileAccessToken()
    if (!accessToken || !isLive()) return false
    try {
      await deleteSavedLookFromMobile(
        receipt.id,
        formatSavedLookIfMatch(receipt.id, receipt.revision),
        { accessToken, signal: signal() }
      )
    } catch (error) {
      if (!(error instanceof MobileSavedLookRequestError && error.status === 404))
        throw error
    }
    if (!isLive()) return false
    attempts.current.delete(body)
    notifyMobileSavedLooksChanged(owner)
    return true
  }

  return { payload, save, undo, savedId: () => attempts.current.get(body)?.receipt?.id }
}

function LookCard(props: CardProps) {
  const { look, number, input, owner, epoch, locale, palette, onSwap, onView } = props
  const labels = getClosetStylingStrings(locale)
  const samples = getGuestPreviewStrings(locale)
  const [editing, setEditing] = useState<SampleGarmentCategory | null>(null)
  const swapButton = useRef<ComponentRef<typeof Pressable> | null>(null)
  const { payload, save, undo, savedId } = useClosetLookSave(props)
  const text = { color: palette.ink }
  const muted = { color: palette.inkMuted }
  return (
    <View
      testID="style-closet-look"
      style={[styles.card, { borderColor: palette.line, backgroundColor: palette.card }]}
    >
      <View>
        <Text accessibilityRole="header" style={[styles.label, text]}>
          {formatClosetString(labels.look, { number })}
        </Text>
        <Text style={muted}>{labels.reasons[look.reason]}</Text>
      </View>
      {look.pieces.map((piece) => {
        const { category } = piece
        const options = look.pinned.includes(category)
          ? []
          : closetSwapOptions(input, look, category)
        const expanded = editing === category && options.length > 0
        return (
          <View key={category} style={styles.group}>
            <View testID={`style-closet-piece-${category}`} style={styles.piece}>
              <PieceArt piece={piece} palette={palette} />
              <View style={styles.fillText}>
                <Text style={text}>{closetPieceName(piece, locale)}</Text>
                <Text testID={`style-closet-role-${category}`} style={muted}>
                  {piece.kind === 'garment' ? labels.owned : labels.example}
                </Text>
              </View>
            </View>
            {options.length > 0 && (
              <PreviewButton
                buttonRef={expanded ? swapButton : undefined}
                testID={`style-closet-swap-${category}`}
                label={formatClosetString(samples.outfit.swapTitle, {
                  category: samples.values.category[category],
                })}
                expanded={expanded}
                palette={palette}
                onPress={() => setEditing(expanded ? null : category)}
              />
            )}
            {expanded && (
              <PieceButtons
                pieces={options}
                testID="style-closet-option"
                locale={locale}
                palette={palette}
                onPick={(id) => {
                  const opener = swapButton.current
                  const next = swapClosetPiece(input, look, category, id)
                  if (next) onSwap(next)
                  setEditing(null)
                  requestAnimationFrame(() => focusElement(opener))
                }}
              />
            )}
          </View>
        )
      })}
      {look.missing.length > 0 ? (
        <Text testID="style-closet-missing" style={text}>
          {`${closetMissingText(look.missing, locale)} ${labels.partial}`}
        </Text>
      ) : (
        <SaveActionButton
          idleLabel={labels.save}
          testID="style-closet-save"
          disabled={!payload}
          requiresNetwork
          ownerKey={`${epoch}:${owner}`}
          resetKey={JSON.stringify(payload)}
          onSave={save}
          onUndo={undo}
          onView={() => {
            const id = savedId()
            if (id) onView(id)
          }}
          barPlacement="inline"
        />
      )}
    </View>
  )
}

function WeatherLine({
  weather,
  locale,
  palette,
}: Shared & { weather: ClosetWeatherUsed }) {
  const { t } = useTranslation()
  const { temperatureUnit } = useNativeDisplayPreferences()
  if (weather.source === 'none') return null
  return (
    <Text testID="style-closet-weather-used" style={{ color: palette.inkMuted }}>
      {weather.source === 'forecast'
        ? `${formatSampleTemperature(weather.forecast.temperature, locale, temperatureUnit)} · ${t(`hero.conditions.${weather.forecast.condition}`)}`
        : closetWeatherLabel(weather.key, locale)}
    </Text>
  )
}

function RequestText({
  text,
  showExamples,
  locale,
  palette,
  onChange,
}: Shared & {
  text: string
  showExamples: boolean
  onChange: (text: string) => void
}) {
  const labels = getClosetStylingStrings(locale)
  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: palette.ink }]}>{labels.requestLabel}</Text>
      <TextInput
        testID="style-closet-text"
        accessibilityLabel={labels.requestLabel}
        accessibilityHint={labels.requestHint}
        value={text}
        multiline
        maxLength={CLOSET_REQUEST_MAX_LENGTH}
        autoComplete="off"
        onChangeText={onChange}
        style={[styles.input, { borderColor: palette.lineStrong, color: palette.ink }]}
      />
      <Text style={{ color: palette.inkMuted }}>{labels.requestHint}</Text>
      {showExamples &&
        labels.examples.map((example, index) => (
          <PreviewButton
            key={example}
            testID={`style-closet-example-${index}`}
            label={example}
            palette={palette}
            onPress={() => onChange(example)}
          />
        ))}
    </View>
  )
}

type Result = ReturnType<typeof styleCloset>

function StyleClosetBody({
  owner,
  epoch,
  locale,
  palette,
  onView,
}: Shared & Member & { onView: (savedLookId: string) => void }) {
  const labels = getClosetStylingStrings(locale)
  const { closet, failed, forecast, readCloset, reload } = useClosetSource(
    { owner, epoch },
    locale
  )
  const hasText = closetRequestTextSupported(locale)
  const scroll = useRef<ComponentRef<typeof ScrollView> | null>(null)
  const resultsSection = useRef<ComponentRef<typeof View> | null>(null)
  const results = useRef<ComponentRef<typeof View> | null>(null)
  const [today, setToday] = useState(deviceToday)
  const [text, setText] = useState('')
  const [constraints, setConstraints] = useState(() => emptyClosetConstraints(today))
  /** Counts requests, so each one moves to its results. Zero shows no looks yet. */
  const [asked, setAsked] = useState(0)
  const [edits, setEdits] = useState<ClosetLookEdits>({})
  const [changed, setChanged] = useState(false)
  /** The text behind the constraints, so asking again keeps the member's edits. */
  const parsedText = useRef<string | null>(null)
  /** Moves when a save finds that the forecast hour has passed. */
  const [now, setNow] = useState(() => Date.now())

  const change = (next: ClosetConstraints) => {
    setConstraints(next)
    setEdits({})
    setChanged(false)
  }
  const submit = () => {
    Keyboard.dismiss()
    const day = forecast ? todayLocalDate(forecast.timezone) : deviceToday()
    setToday(day)
    setNow(Date.now())
    if (hasText && text !== parsedText.current) {
      parsedText.current = text
      change(parseClosetRequest(text, day))
    } else if (constraints.date === today && day !== today) {
      change({ ...constraints, date: day })
    }
    setAsked((count) => count + 1)
  }

  const ready = closet !== null && forecast !== undefined
  useEffect(() => {
    if (asked === 0 || !ready) return
    // The results are mounted by the next frame. They are measured then, because a slow phone can
    // deliver their layout event after that frame, which left the panel at its top.
    const frame = requestAnimationFrame(() => {
      const content = scroll.current?.getInnerViewRef()
      const focusResults = () => focusElement(results.current)
      if (!content || !resultsSection.current) return focusResults()
      resultsSection.current.measureLayout(
        content,
        (_x, y) => {
          scroll.current?.scrollTo({ y, animated: false })
          focusResults()
        },
        focusResults
      )
    })
    return () => cancelAnimationFrame(frame)
  }, [asked, ready])

  const input = useMemo<ClosetStyleInput>(
    () => ({
      constraints,
      inventory: closet ?? [],
      forecast: closetForecast(
        forecast ?? null,
        constraints.date,
        constraints.period,
        now
      ),
    }),
    [closet, constraints, forecast, now]
  )
  const result: Result | null = useMemo(
    () => (asked > 0 && ready ? styleCloset(input) : null),
    [asked, input, ready]
  )
  // iOS has no live regions, so each new answer is spoken here on both platforms.
  const summary = result ? closetResultSummary(result, locale) : null
  useEffect(() => {
    if (summary) AccessibilityInfo.announceForAccessibility(summary)
  }, [summary])
  const verify = async (look: ClosetLook) => {
    const inventory = await readCloset()
    if (!inventory) return false
    const at = Date.now()
    const current = closetForecast(
      forecast ?? null,
      constraints.date,
      constraints.period,
      at
    )
    const sameWeather = JSON.stringify(current) === JSON.stringify(input.forecast)
    if (sameWeather && isClosetLookCurrent({ ...input, inventory, now: at }, look))
      return true
    setNow(at)
    setEdits({})
    setChanged(true)
    return false
  }
  const controls = (
    <Controls
      constraints={constraints}
      today={today}
      locale={locale}
      palette={palette}
      onChange={change}
    />
  )

  return (
    <ScrollView
      ref={scroll}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      {hasText ? (
        <RequestText
          text={text}
          showExamples={asked === 0}
          locale={locale}
          palette={palette}
          onChange={setText}
        />
      ) : (
        controls
      )}
      <PreviewButton
        label={labels.submit}
        testID="style-closet-submit"
        primary
        palette={palette}
        onPress={submit}
      />
      {hasText && asked > 0 && controls}
      <SourceStatus
        failed={failed && !closet}
        loading={asked > 0 && !ready}
        locale={locale}
        palette={palette}
        onRetry={reload}
      />
      {result && (
        <View ref={resultsSection} style={styles.section}>
          <View ref={results} accessible accessibilityRole="header" tabIndex={-1}>
            <Text
              testID="style-closet-results-title"
              style={[styles.heading, { color: palette.ink }]}
            >
              {closetLookTitle(constraints.occasion, locale)}
            </Text>
          </View>
          <WeatherLine weather={result.weather} locale={locale} palette={palette} />
          <View>
            {changed && <Text style={{ color: palette.ink }}>{labels.changed}</Text>}
            {result.state === 'partial' && result.looks.length === 0 && (
              <Text testID="style-closet-no-look" style={{ color: palette.ink }}>
                {labels.noLook}
              </Text>
            )}
          </View>
          <Questions
            result={result}
            constraints={constraints}
            locale={locale}
            palette={palette}
            onAnswer={(next) => {
              change(next)
              focusElement(results.current)
            }}
          />
          {editedClosetLooks(input, result.looks, edits).map(
            ({ baseKey, look }, index) => (
              <LookCard
                key={baseKey}
                look={look}
                number={index + 1}
                input={input}
                weather={result.weather}
                owner={owner}
                epoch={epoch}
                locale={locale}
                palette={palette}
                onSwap={(next) =>
                  setEdits((current) => ({ ...current, [baseKey]: next }))
                }
                onVerify={verify}
                onView={onView}
              />
            )
          )}
        </View>
      )}
    </ScrollView>
  )
}

function SourceStatus({
  failed,
  loading,
  locale,
  palette,
  onRetry,
}: Shared & { failed: boolean; loading: boolean; onRetry: () => void }) {
  const labels = getClosetStylingStrings(locale)
  if (failed)
    return (
      <View style={styles.group}>
        <Text
          accessibilityRole="alert"
          testID="style-closet-load-failed"
          style={{ color: palette.ink }}
        >
          {labels.loadFailed}
        </Text>
        <PreviewButton
          label={labels.retry}
          testID="style-closet-retry"
          palette={palette}
          onPress={onRetry}
        />
      </View>
    )
  if (!loading) return null
  return (
    <Text
      accessibilityLiveRegion="polite"
      testID="style-closet-loading"
      style={{ color: palette.ink }}
    >
      {labels.loading}
    </Text>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fillText: { flex: 1 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { flex: 1, fontSize: 24, fontWeight: '700' },
  heading: { fontSize: 18, fontWeight: '700' },
  label: { fontWeight: '700' },
  content: { gap: 20, paddingHorizontal: 20, paddingVertical: 12 },
  section: { gap: 16 },
  group: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { borderRadius: 12, borderWidth: 1, gap: 12, padding: 12 },
  piece: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  art: { borderRadius: 8, height: ART_SIZE, width: ART_SIZE },
  placeholder: { borderStyle: 'dashed', borderWidth: 1 },
  input: {
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 16,
    minHeight: 72,
    padding: 12,
    textAlignVertical: 'top',
  },
  checkRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 44 },
  check: {
    alignItems: 'center',
    borderRadius: 4,
    borderWidth: 1,
    height: 24,
    justifyContent: 'center',
    width: 24,
  },
})
