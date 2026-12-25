'use client'
// Story CC-9.1 owner: Style my closet. The member's request becomes editable constraints on this
// device, and the shared rules pick looks from the closet read here. The request text stays in
// this component; only the chosen pieces reach the saved look.
// Learning path Step 127: Style my closet from a plain request.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-127-style-my-closet-from-a-plain-request

import {
  addClosetTerm,
  buildClosetSavedLookInput,
  clearClosetPiece,
  CLOSET_OCCASIONS,
  CLOSET_PERIODS,
  CLOSET_REQUEST_MAX_LENGTH,
  CLOSET_TERM_GROUPS,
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
  CLOSET_WEATHER_KEYS,
  closetWeatherLabel,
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
import { useRouter } from 'next/navigation'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'
import { getI18n } from '../../../i18n'
import { useDisplayPreferences } from '../../../lib/display-preferences'
import { getRitualFromWeb } from '../../../lib/ritual'
import {
  createSavedLookFromWeb,
  deleteSavedLookFromWeb,
  formatSavedLookIfMatch,
  notifySavedLooksChanged,
  SavedLookRequestError,
} from '../../../lib/saved-looks'
import {
  captureWebStyleBearer,
  currentWebStyleScope,
  useMountSignal,
} from '../../../lib/use-web-session'
import { listGarmentsFromWeb } from '../../../lib/wardrobe'
import { AccessibleModal } from '../accessible-modal'
import { SampleGarmentArt } from '../guest-preview/sample-garment-art'
import { SaveActionButton, SaveFeedbackProvider } from '../save-feedback'
import { savedLookHref } from './looks-address'

const button =
  'min-h-touch rounded-lg border border-line-strong bg-page px-3 py-2 text-sm font-semibold text-ink disabled:opacity-60 [overflow-wrap:anywhere]'
const field =
  'min-h-touch w-full min-w-0 rounded-lg border border-line-strong bg-page px-3 py-2 text-base text-ink'
const textAction = 'min-h-touch px-2 text-sm font-semibold text-ink underline'

type Labels = ReturnType<typeof getClosetStylingStrings>
type Closet = readonly ClosetInventoryItem[]

const deviceToday = () =>
  todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')

export function StyleClosetEntry({ owner, scope }: { owner: string; scope: string }) {
  const { i18n } = useTranslation('translation', { i18n: getI18n(), useSuspense: false })
  const [open, setOpen] = useState(false)
  const invoker = useRef<HTMLButtonElement | null>(null)
  return (
    <>
      <button
        ref={invoker}
        type="button"
        data-testid="style-closet-open"
        className={`${button} w-full`}
        onClick={() => setOpen(true)}
      >
        {getClosetStylingStrings(i18n.language).title}
      </button>
      {open && (
        <StyleClosetPanel
          owner={owner}
          scope={scope}
          locale={i18n.language}
          invoker={invoker}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** The member's closet and forecast. Both reads drop their answer once the session moves on. */
function useClosetSource(scope: string, locale: string) {
  const [closet, setCloset] = useState<Closet | null>(null)
  const [failed, setFailed] = useState(false)
  const [forecast, setForecast] = useState<ClosetForecastSource | null>()
  const reads = useRef(0)
  /** The newest read that answered, so an older one never replaces or stands in for it. */
  const answered = useRef<{ read: number; items: Closet } | null>(null)
  const mountSignal = useMountSignal()

  const readCloset = useCallback(async (): Promise<Closet | null> => {
    const signal = mountSignal()
    const read = ++reads.current
    const items = await listGarmentsFromWeb(signal)
    if (signal.aborted || currentWebStyleScope() !== scope) return null
    if (answered.current && answered.current.read > read) return answered.current.items
    answered.current = { read, items }
    setCloset(items)
    setFailed(false)
    return items
  }, [mountSignal, scope])

  const reload = useCallback(() => {
    setFailed(false)
    const signal = mountSignal()
    const pending = readCloset()
    const read = reads.current
    pending.catch(() => {
      // An aborted or superseded read says nothing about the one that replaced it.
      if (signal.aborted || read !== reads.current) return
      if (currentWebStyleScope() === scope) setFailed(true)
    })
  }, [mountSignal, readCloset, scope])

  useEffect(() => {
    reload()
    const controller = new AbortController()
    const token = captureWebStyleBearer(scope)
    const settle = (source: ClosetForecastSource | null) => {
      if (!controller.signal.aborted && currentWebStyleScope() === scope)
        setForecast(source)
    }
    if (token) {
      getRitualFromWeb(token, locale, controller.signal).then(
        ({ weather }) => settle(weather),
        // No city, no consent or a failed read all mean the same here: no forecast.
        () => settle(null)
      )
    } else settle(null)
    return () => controller.abort()
  }, [locale, reload, scope])

  // Signed photo addresses expire; a fresh closet read signs them again.
  const expiry = closet ? nextStylePiecePhotoExpiry(closet, Date.now()) : Infinity
  useEffect(() => scheduleStylePiecePhotoExpiry(expiry, reload), [expiry, reload])

  return { closet, failed, forecast, readCloset, reload }
}

function PieceArt({ piece }: { piece: ClosetPiece }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const box = 'h-14 w-14 shrink-0 rounded-md bg-card-muted'
  if (piece.kind === 'catalog')
    return (
      <span className={box}>
        <SampleGarmentArt garment={piece.garment} className="h-full w-full p-1" />
      </span>
    )
  const url = piece.photo?.url
  return url && url !== failedUrl ? (
    // A signed wardrobe URL is rendered directly and never passed to an image proxy.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
      className={`${box} object-cover`}
    />
  ) : (
    <span
      aria-hidden="true"
      data-testid="style-closet-photo-placeholder"
      className={`${box} border border-dashed border-line-strong`}
    />
  )
}

function PieceButtons({
  pieces,
  locale,
  testId,
  onPick,
}: {
  pieces: readonly ClosetPiece[]
  locale: string
  testId: string
  onPick: (id: string) => void
}) {
  const labels = getClosetStylingStrings(locale)
  return (
    <ul className="space-y-2">
      {pieces.map((piece) => (
        <li key={piece.id}>
          <button
            type="button"
            data-testid={`${testId}-${piece.id}`}
            data-kind={piece.kind}
            className={`${button} flex w-full items-center gap-3 text-left`}
            onClick={() => onPick(piece.id)}
          >
            <PieceArt piece={piece} />
            <span className="min-w-0">
              {closetPieceName(piece, locale)}
              <span className="block text-xs font-normal text-ink-soft">
                {piece.kind === 'garment' ? labels.owned : labels.example}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function SelectField<T extends string>({
  label,
  testId,
  value,
  options,
  onChange,
}: {
  label: string
  testId: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <label className="block min-w-0 text-sm font-semibold">
      <span className="mb-1 block">{label}</span>
      <select
        data-testid={testId}
        value={value}
        className={field}
        onChange={(event) => {
          const next = options.find((option) => option.value === event.target.value)
          if (next) onChange(next.value)
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function TermGroup({
  group,
  constraints,
  locale,
  onChange,
}: {
  group: ClosetTermGroup
  constraints: ClosetConstraints
  locale: string
  onChange: (next: ClosetConstraints) => void
}) {
  const labels = getClosetStylingStrings(locale)
  const headingId = useId()
  const add = useRef<HTMLSelectElement | null>(null)
  const options = closetTermOptions(constraints, group, locale)
  return (
    <div role="group" aria-labelledby={headingId} data-testid={`style-closet-${group}`}>
      <p id={headingId} className="mb-1 text-sm font-semibold">
        {labels[group]}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {constraints[group].map((term) => {
          const name = closetTermText(term, locale)
          return (
            <button
              key={closetTermKey(term)}
              type="button"
              data-testid={`style-closet-${group}-term`}
              aria-label={formatClosetString(labels.remove, { item: name })}
              className={button}
              onClick={() => {
                onChange(removeClosetTerm(constraints, group, term))
                add.current?.focus()
              }}
            >
              {name} <span aria-hidden="true">×</span>
            </button>
          )
        })}
        <select
          ref={add}
          data-testid={`style-closet-${group}-add`}
          aria-label={`${labels[group]}: ${labels.add}`}
          value=""
          className={`${field} max-w-48`}
          onChange={(event) => {
            const option = options.find(({ key }) => key === event.target.value)
            if (option)
              onChange(addClosetTerm(constraints, group, option.term, option.narrows))
          }}
        >
          <option value="">{labels.add}</option>
          {options.map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

function Controls({
  constraints,
  today,
  locale,
  onChange,
}: {
  constraints: ClosetConstraints
  today: string
  locale: string
  onChange: (next: ClosetConstraints) => void
}) {
  const labels = getClosetStylingStrings(locale)
  const headingId = useId()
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
    <section
      aria-labelledby={headingId}
      data-testid="style-closet-controls"
      className="space-y-3"
    >
      <h3 id={headingId} className="font-semibold">
        {labels.controls}
      </h3>
      <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
        <SelectField
          label={labels.occasion}
          testId="style-closet-occasion"
          value={constraints.occasion ?? 'any'}
          options={[
            { value: 'any' as const, label: labels.anyOccasion },
            ...CLOSET_OCCASIONS.map((value) => ({
              value,
              label: closetOccasionLabel(value, locale),
            })),
          ]}
          onChange={(value) => edit({ occasion: value === 'any' ? null : value })}
        />
        <SelectField
          label={labels.day}
          testId="style-closet-day"
          value={constraints.date}
          options={closetDayOptions(today, constraints.date, locale)}
          onChange={(date) => edit({ date })}
        />
        <SelectField
          label={labels.period}
          testId="style-closet-period"
          value={constraints.period ?? 'any'}
          options={[
            { value: 'any' as const, label: labels.anyTime },
            ...CLOSET_PERIODS.map((value) => ({ value, label: labels.periods[value] })),
          ]}
          onChange={(value) => edit({ period: value === 'any' ? null : value })}
        />
      </div>
      <SelectField
        label={labels.weather}
        testId="style-closet-weather"
        value={constraints.weather}
        options={weatherOptions}
        onChange={(weather) => edit({ weather })}
      />
      {CLOSET_TERM_GROUPS.map((group) => (
        <TermGroup
          key={group}
          group={group}
          constraints={constraints}
          locale={locale}
          onChange={onChange}
        />
      ))}
      <label className="flex min-h-touch items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          data-testid="style-closet-catalog"
          checked={constraints.allowCatalog}
          className="h-5 min-h-0 w-5 min-w-0 shrink-0 accent-ink"
          onChange={(event) => edit({ allowCatalog: event.target.checked })}
        />
        {labels.allowCatalog}
      </label>
    </section>
  )
}

function Notice({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div
      data-testid={testId}
      className="space-y-2 rounded-lg border border-notice-line bg-notice-surface p-3 text-sm text-notice-ink"
    >
      {children}
    </div>
  )
}

function Questions({
  result,
  constraints,
  locale,
  onAnswer,
}: {
  result: ReturnType<typeof styleCloset>
  constraints: ClosetConstraints
  locale: string
  /** Applies an answer and returns focus to the results, since its button goes away. */
  onAnswer: (next: ClosetConstraints) => void
}) {
  const labels = getClosetStylingStrings(locale)
  const dropButton = (group: ClosetTermGroup, term: ClosetTerm) => (
    <button
      key={`${group}-${closetTermKey(term)}`}
      type="button"
      data-testid={`style-closet-drop-${group}`}
      className={button}
      onClick={() => onAnswer(removeClosetTerm(constraints, group, term))}
    >
      {formatClosetString(labels.remove, {
        item: `${labels[group]}: ${closetTermText(term, locale)}`,
      })}
    </button>
  )
  return (
    <>
      {constraints.unrecognized.length > 0 && (
        <p data-testid="style-closet-unused" className="text-sm text-ink-soft">
          {formatClosetString(labels.unused, {
            words: constraints.unrecognized.join(', '),
          })}
        </p>
      )}
      {result.issues.map((issue, index) => (
        <Notice
          key={`${issue.kind}-${index}`}
          testId={`style-closet-issue-${issue.kind}`}
        >
          <p>{closetIssueText(issue, locale)}</p>
          {issue.kind === 'choose' && (
            <PieceButtons
              pieces={issue.candidates}
              locale={locale}
              testId="style-closet-choose"
              onPick={(id) => onAnswer(pickClosetPiece(constraints, issue.term, id))}
            />
          )}
          <div className="flex flex-wrap gap-2">
            {closetIssueTerms(issue).map(({ group, term }) => dropButton(group, term))}
          </div>
        </Notice>
      ))}
      {result.notices.map((notice, index) => (
        <Notice
          key={`${notice.kind}-${index}`}
          testId={`style-closet-notice-${notice.kind}`}
        >
          {notice.kind === 'held-out' ? (
            <details>
              <summary className="min-h-touch cursor-pointer py-2">
                {closetNoticeText(notice, locale)}
              </summary>
              <PieceButtons
                pieces={notice.pieces}
                locale={locale}
                testId="style-closet-clear"
                onPick={(id) => onAnswer(clearClosetPiece(constraints, notice.term, id))}
              />
            </details>
          ) : (
            <p>{closetNoticeText(notice, locale)}</p>
          )}
          {notice.kind === 'slot-excluded' && (
            <div className="flex flex-wrap gap-2">
              {notice.terms.map((term) => dropButton('exclude', term))}
            </div>
          )}
        </Notice>
      ))}
    </>
  )
}

type SaveAttempt = { key: string; receipt?: { id: string; revision: number } }

function LookCard({
  look,
  number,
  input,
  weather,
  owner,
  scope,
  locale,
  labels,
  onSwap,
  onVerify,
}: {
  look: ClosetLook
  number: number
  input: ClosetStyleInput
  weather: ClosetWeatherUsed
  owner: string
  scope: string
  locale: string
  labels: Labels
  onSwap: (next: ClosetLook) => void
  /** Reads the closet again and answers whether this look may still be saved. */
  onVerify: (look: ClosetLook) => Promise<boolean>
}) {
  const router = useRouter()
  const samples = getGuestPreviewStrings(locale)
  const mountSignal = useMountSignal()
  const [editing, setEditing] = useState<SampleGarmentCategory | null>(null)
  const swapButton = useRef<HTMLButtonElement | null>(null)
  /** One attempt per payload, so a look saved again after a swap keeps its key. */
  const attempts = useRef(new Map<string, SaveAttempt>())
  const heading = formatClosetString(labels.look, { number })
  const payload = buildClosetSavedLookInput(
    look,
    weather,
    closetLookTitle(input.constraints.occasion, locale)
  )
  const live = (signal: AbortSignal) =>
    !signal.aborted && currentWebStyleScope() === scope
  const body = JSON.stringify(payload)
  /** Counts what the card has shown, so swapping away and back still ends a pending save. */
  const shown = useRef(0)
  useLayoutEffect(() => {
    shown.current += 1
  }, [body])

  const save = async () => {
    const started = shown.current
    const signal = mountSignal()
    if (!payload || !(await onVerify(look))) return false
    const token = captureWebStyleBearer(scope)
    // A piece swapped during the check leaves this look off the screen, so it is not saved.
    if (!token || !live(signal) || shown.current !== started) return false
    const current = attempts.current.get(body) ?? { key: createIdempotencyKey() }
    attempts.current.set(body, current)
    const alreadySaved = Boolean(current.receipt)
    try {
      const { id, revision } = await createSavedLookFromWeb(payload, {
        accessToken: token,
        idempotencyKey: current.key,
        signal,
      })
      if (!live(signal)) return false
      current.receipt = { id, revision }
    } catch (error) {
      if (error instanceof SavedLookRequestError && error.status === 409)
        attempts.current.delete(body)
      throw error
    }
    notifySavedLooksChanged(owner)
    return { saved: true, undoable: !alreadySaved }
  }

  const undo = async () => {
    const signal = mountSignal()
    const receipt = attempts.current.get(body)?.receipt
    const token = captureWebStyleBearer(scope)
    if (!receipt || !token || !live(signal)) return false
    try {
      await deleteSavedLookFromWeb(
        receipt.id,
        formatSavedLookIfMatch(receipt.id, receipt.revision),
        { accessToken: token, signal }
      )
    } catch (error) {
      if (!(error instanceof SavedLookRequestError && error.status === 404)) throw error
    }
    if (!live(signal)) return false
    attempts.current.delete(body)
    notifySavedLooksChanged(owner)
    return true
  }

  return (
    <article
      data-testid="style-closet-look"
      data-look-key={look.key}
      data-surface="card"
      aria-label={heading}
      className="space-y-3 rounded-xl border border-line bg-card p-3"
    >
      <div>
        <h4 className="font-semibold">{heading}</h4>
        <p className="text-sm text-ink-soft">{labels.reasons[look.reason]}</p>
      </div>
      <ul className="space-y-3">
        {look.pieces.map((piece) => {
          const { category } = piece
          const options = look.pinned.includes(category)
            ? []
            : closetSwapOptions(input, look, category)
          const expanded = editing === category && options.length > 0
          const swapLabel = formatClosetString(samples.outfit.swapTitle, {
            category: samples.values.category[category],
          })
          return (
            <li key={category}>
              <div
                data-testid={`style-closet-piece-${category}`}
                data-kind={piece.kind}
                data-item-id={piece.id}
                className="flex items-center gap-3"
              >
                <PieceArt piece={piece} />
                <div className="min-w-0 flex-1 text-sm">
                  <p>{closetPieceName(piece, locale)}</p>
                  <p className="text-xs text-ink-soft">
                    {piece.kind === 'garment' ? labels.owned : labels.example}
                  </p>
                  {options.length > 0 && (
                    <button
                      type="button"
                      data-testid={`style-closet-swap-${category}`}
                      aria-expanded={expanded}
                      className={`${textAction} -ml-2 text-left`}
                      onClick={(event) => {
                        swapButton.current = event.currentTarget
                        setEditing(expanded ? null : category)
                      }}
                    >
                      {swapLabel}
                    </button>
                  )}
                </div>
              </div>
              {expanded && (
                <div role="group" aria-label={swapLabel} className="mt-2 pl-2">
                  <PieceButtons
                    pieces={options}
                    locale={locale}
                    testId="style-closet-option"
                    onPick={(id) => {
                      const next = swapClosetPiece(input, look, category, id)
                      if (next) onSwap(next)
                      setEditing(null)
                      swapButton.current?.focus()
                    }}
                  />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {look.missing.length > 0 ? (
        <p data-testid="style-closet-missing" className="text-sm font-semibold">
          {closetMissingText(look.missing, locale)}{' '}
          <span className="font-normal">{labels.partial}</span>
        </p>
      ) : (
        <SaveActionButton
          idleLabel={labels.save}
          requiresNetwork
          disabled={!payload}
          data-testid="style-closet-save"
          ownerKey={scope}
          resetKey={JSON.stringify(payload)}
          onSave={save}
          onUndo={undo}
          onView={() => {
            const id = attempts.current.get(body)?.receipt?.id
            if (id) router.push(savedLookHref(id))
          }}
          barPlacement="inline"
        />
      )}
    </article>
  )
}

function WeatherLine({
  weather,
  locale,
}: {
  weather: ClosetWeatherUsed
  locale: string
}) {
  const { t } = useTranslation('translation', { i18n: getI18n(), useSuspense: false })
  const { temperatureUnit } = useDisplayPreferences()
  if (weather.source === 'none') return null
  const text =
    weather.source === 'forecast'
      ? `${formatSampleTemperature(weather.forecast.temperature, locale, temperatureUnit)} · ${t(`home.today.conditions.${weather.forecast.condition}`)}`
      : closetWeatherLabel(weather.key, locale)
  return (
    <p data-testid="style-closet-weather-used" className="text-sm text-ink-soft">
      {text}
    </p>
  )
}

function RequestText({
  text,
  labels,
  showExamples,
  onChange,
}: {
  text: string
  labels: Labels
  showExamples: boolean
  onChange: (text: string) => void
}) {
  const id = useId()
  const input = useRef<HTMLTextAreaElement | null>(null)
  return (
    <>
      <label htmlFor={id} className="block font-semibold">
        {labels.requestLabel}
      </label>
      <textarea
        ref={input}
        id={id}
        data-testid="style-closet-text"
        aria-describedby={`${id}-hint`}
        value={text}
        rows={2}
        maxLength={CLOSET_REQUEST_MAX_LENGTH}
        autoComplete="off"
        className={field}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={`${id}-hint`} className="text-sm text-ink-soft">
        {labels.requestHint}
      </p>
      {showExamples && (
        <ul className="space-y-1">
          {labels.examples.map((example, index) => (
            <li key={example}>
              <button
                type="button"
                data-testid={`style-closet-example-${index}`}
                className={`${textAction} text-left`}
                onClick={() => {
                  onChange(example)
                  input.current?.focus()
                }}
              >
                {example}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function StyleClosetBody({
  owner,
  scope,
  locale,
  labels,
}: {
  owner: string
  scope: string
  locale: string
  labels: Labels
}) {
  const { closet, failed, forecast, readCloset, reload } = useClosetSource(scope, locale)
  const hasText = closetRequestTextSupported(locale)
  const headingId = useId()
  const resultsRef = useRef<HTMLHeadingElement | null>(null)
  const [today, setToday] = useState(deviceToday)
  const [text, setText] = useState('')
  const [constraints, setConstraints] = useState(() => emptyClosetConstraints(today))
  /** Counts requests, so each one moves focus to its results. Zero shows no looks yet. */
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
  const submit = (event: FormEvent) => {
    event.preventDefault()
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
    if (asked > 0 && ready) resultsRef.current?.focus()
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
  const result = useMemo(
    () => (asked > 0 && ready ? styleCloset(input) : null),
    [asked, input, ready]
  )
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

  return (
    <div className="mt-4 space-y-5" data-testid="style-closet-panel">
      <form onSubmit={submit} className="space-y-3">
        {hasText && (
          <RequestText
            text={text}
            labels={labels}
            showExamples={asked === 0}
            onChange={setText}
          />
        )}
        {!hasText && (
          <Controls
            constraints={constraints}
            today={today}
            locale={locale}
            onChange={change}
          />
        )}
        <button type="submit" data-testid="style-closet-submit" className={button}>
          {labels.submit}
        </button>
      </form>

      {hasText && asked > 0 && (
        <Controls
          constraints={constraints}
          today={today}
          locale={locale}
          onChange={change}
        />
      )}

      {failed && !closet && (
        <div role="alert" className="space-y-2 text-sm">
          <p data-testid="style-closet-load-failed">{labels.loadFailed}</p>
          <button type="button" className={button} onClick={reload}>
            {labels.retry}
          </button>
        </div>
      )}
      {asked > 0 && !ready && !failed && (
        <p role="status" data-testid="style-closet-loading" className="text-sm">
          {labels.loading}
        </p>
      )}
      {result && (
        <section aria-labelledby={headingId} className="space-y-3">
          <h3 id={headingId} ref={resultsRef} tabIndex={-1} className="font-semibold">
            {closetLookTitle(constraints.occasion, locale)}
          </h3>
          <WeatherLine weather={result.weather} locale={locale} />
          <div role="status" className="space-y-3">
            <p className="sr-only" data-testid="style-closet-summary">
              {closetResultSummary(result, locale)}
            </p>
            {changed && <p className="text-sm">{labels.changed}</p>}
            {result.state === 'partial' && result.looks.length === 0 && (
              <p data-testid="style-closet-no-look" className="text-sm">
                {labels.noLook}
              </p>
            )}
          </div>
          <Questions
            result={result}
            constraints={constraints}
            locale={locale}
            onAnswer={(next) => {
              change(next)
              resultsRef.current?.focus()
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
                scope={scope}
                locale={locale}
                labels={labels}
                onSwap={(next) =>
                  setEdits((current) => ({ ...current, [baseKey]: next }))
                }
                onVerify={verify}
              />
            )
          )}
        </section>
      )}
    </div>
  )
}

function StyleClosetPanel({
  owner,
  scope,
  locale,
  invoker,
  onClose,
}: {
  owner: string
  scope: string
  locale: string
  invoker: RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const labels = getClosetStylingStrings(locale)
  return (
    <AccessibleModal
      isOpen
      onClose={onClose}
      titleId="style-closet-heading"
      title={labels.title}
      closeLabel={getGuestPreviewStrings(locale).chrome.close}
      invokingElementRef={invoker}
      fallbackFocusSelector="[data-testid='style-closet-open']"
    >
      <SaveFeedbackProvider inline renderOfflineLine>
        {/* Another member or a new session starts from an empty request and closet. */}
        <StyleClosetBody
          key={scope}
          owner={owner}
          scope={scope}
          locale={locale}
          labels={labels}
        />
      </SaveFeedbackProvider>
    </AccessibleModal>
  )
}
