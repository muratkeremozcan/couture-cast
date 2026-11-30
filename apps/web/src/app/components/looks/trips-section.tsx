'use client'

import { useDisplayPreferences } from '../../../lib/display-preferences'
import Link from 'next/link'
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  abortError,
  createTripsClient,
  ResponseError,
  TripsPlan,
} from '@couture/api-client'
import { tripDateTimestamp } from '@couture/api-client/contracts/http'
import { getGuestPreviewStrings, SAMPLE_CATALOG, sampleGarmentText } from '@couture/utils'
import { getI18n } from '../../../i18n'
import { createWebApiClient } from '../../../lib/api-client'
import { formatPlannerTemperature } from '../../../lib/planner'
import { SET_CITY_FROM_PLANNER } from '../../../lib/ritual'
import {
  captureWebStyleBearer,
  currentWebStyleScope,
  currentWebSessionOwner,
  isSessionRecheckError,
  readAsMember,
  useWebStyleScope,
} from '../../../lib/use-web-session'
import { LooksCollage, savedLookCells, useSavedLookName } from './looks-tile'

const buttonBase =
  'inline-flex min-h-touch items-center justify-center rounded-lg border px-3 py-2 text-sm font-semibold focus-visible:outline-focus-essential disabled:opacity-50'
const button = `${buttonBase} border-line-strong text-ink`
const primary = `${buttonBase} border-inverse bg-inverse text-on-inverse`
const field =
  'min-h-touch min-w-0 w-full rounded-lg border border-line-strong bg-page px-3 text-ink'

type TripsSectionProps = {
  renderPlan?: (entry?: ReactNode) => ReactNode
}

export function TripsSection({ renderPlan }: TripsSectionProps) {
  const scope = useWebStyleScope()
  return scope ? (
    <MemberTrips key={scope} scope={scope} renderPlan={renderPlan} />
  ) : (
    (renderPlan?.() ?? null)
  )
}

function MemberTrips({ scope, renderPlan }: TripsSectionProps & { scope: string }) {
  const { t } = useTranslation('translation', {
    i18n: getI18n(),
    useSuspense: false,
  })
  const [plan] = useState(() => {
    const current = () => scope === currentWebStyleScope()
    const owner = currentWebSessionOwner()
    const api = createTripsClient(
      (signal) => {
        const accessToken = captureWebStyleBearer(scope)
        if (signal.aborted || !accessToken) throw abortError('Trip request superseded')
        return createWebApiClient({ accessToken })
      },
      (send, signal) =>
        owner
          ? readAsMember(
              owner,
              send,
              (error) => error instanceof ResponseError && error.response.status === 401,
              signal
            ).catch((error: unknown) => {
              if (isSessionRecheckError(error)) {
                throw new ResponseError(new Response(null, { status: 503 }))
              }
              throw error
            })
          : send()
    )
    return new TripsPlan(api, api.listLocations, api.listLooks, current)
  })
  const state = useSyncExternalStore(plan.subscribe, plan.getSnapshot, plan.getSnapshot)
  const heading = useRef<HTMLHeadingElement>(null)
  const entry = useRef<HTMLAnchorElement>(null)
  const handledFragment = useRef<string | null>(null)
  const visible = state.access === 'ready' || state.access === 'failed'
  const canJump = renderPlan !== undefined && visible

  useEffect(() => {
    if (!canJump) return
    const focusDestination = () => {
      const hash = window.location.hash
      const previousHash = handledFragment.current
      if (hash === previousHash) return
      handledFragment.current = hash
      if (hash === '#trips-heading') {
        heading.current?.scrollIntoView({ block: 'start' })
        heading.current?.focus({ preventScroll: true })
      } else if (
        hash === '#planner-trips-entry' ||
        (hash === '' && previousHash === '#trips-heading')
      ) {
        entry.current?.scrollIntoView({ block: 'center' })
        entry.current?.focus({ preventScroll: true })
      }
    }
    focusDestination()
    window.addEventListener('hashchange', focusDestination)
    return () => window.removeEventListener('hashchange', focusDestination)
  }, [canJump])

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'hidden') void plan.refresh()
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
      plan.cancel()
    }
  }, [plan])

  return (
    <>
      {renderPlan?.(
        state.access === 'loading' ? (
          <div aria-hidden="true" className="min-h-11" />
        ) : (
          visible && (
            <a
              ref={entry}
              id="planner-trips-entry"
              href="#trips-heading"
              data-testid="planner-trips-entry"
              className="flex min-h-11 w-full scroll-mt-24 items-center rounded-md border border-line-strong bg-theme-card-bg px-3 py-1 text-sm font-semibold text-theme-card-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              {t('trips.title')}
            </a>
          )
        )
      )}
      {visible && (
        <TripsContent
          plan={plan}
          state={state}
          headingRef={heading}
          returnControl={
            canJump && (
              <a
                href="#planner-trips-entry"
                data-testid="planner-trips-return"
                className={button}
              >
                {t('trips.backToPlan')}
              </a>
            )
          }
        />
      )}
    </>
  )
}

function TripsContent({
  plan,
  state,
  headingRef,
  returnControl,
}: {
  plan: TripsPlan
  state: ReturnType<TripsPlan['getSnapshot']>
  headingRef: Ref<HTMLHeadingElement>
  returnControl?: ReactNode
}) {
  const { t, i18n } = useTranslation('translation', {
    i18n: getI18n(),
    useSuspense: false,
  })
  const locale = i18n.language
  const { busy, picker } = state
  const dateFormat = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const displayDate = (date: string) => dateFormat.format(tripDateTimestamp(date))
  const span = (start: string, end: string) =>
    start === end ? displayDate(start) : `${displayDate(start)} – ${displayDate(end)}`

  return (
    <section
      aria-labelledby="trips-heading"
      data-testid="trips-section"
      className="space-y-4 border-t border-line pt-5"
    >
      <h2
        id="trips-heading"
        ref={headingRef}
        tabIndex={returnControl ? -1 : undefined}
        data-testid="trips-heading"
        className="scroll-mt-24 text-lg font-semibold text-ink"
      >
        {t('trips.title')}
      </h2>
      {returnControl}
      {state.access === 'failed' && (
        <>
          <p role="alert" className="text-sm text-ink-muted">
            {t('trips.error')}
          </p>
          <button type="button" className={button} onClick={() => void plan.refresh()}>
            {t('trips.retry')}
          </button>
        </>
      )}
      {state.access === 'ready' && state.view === 'list' && (
        <TripSummaries
          plan={plan}
          trips={state.trips}
          nextCursor={state.nextCursor}
          busy={busy}
          span={span}
        />
      )}
      {state.access === 'ready' && state.view !== 'list' && !picker && (
        <button
          type="button"
          className={button}
          disabled={busy && state.view !== 'packing'}
          onClick={plan.back}
        >
          {t(state.view === 'packing' ? 'trips.packing.back' : 'trips.back')}
        </button>
      )}
      {state.view === 'create' && (
        <TripDraft
          locations={state.locations}
          draft={state.draft}
          busy={busy}
          error={state.error}
          plan={plan}
        />
      )}
      {state.view === 'packing' && <TripPacking state={state} plan={plan} />}
      {state.view === 'detail' && (
        <TripDetailView state={state} plan={plan} displayDate={displayDate} span={span} />
      )}
      <TripStatus state={state} />
    </section>
  )
}

function TripStatus({ state }: { state: ReturnType<TripsPlan['getSnapshot']> }) {
  const { t } = useTranslation('translation', { i18n: getI18n(), useSuspense: false })
  if (state.view === 'packing') return null
  return (
    <>
      {state.error && (
        <p role="alert" className="text-sm text-ink">
          {t(state.error === 'dates' ? 'trips.dateError' : 'trips.error')}
        </p>
      )}
      {state.busy && (
        <p role="status" className="text-sm text-ink-muted">
          {t('trips.loading')}
        </p>
      )}
      {state.saved && (
        <p role="status" className="sr-only">
          {t('trips.lookSaved')}
        </p>
      )}
    </>
  )
}

function TripDetailView({
  state,
  plan,
  displayDate,
  span,
}: {
  state: ReturnType<TripsPlan['getSnapshot']>
  plan: TripsPlan
  displayDate: (date: string) => string
  span: (start: string, end: string) => string
}) {
  const { temperatureUnit } = useDisplayPreferences()
  const { t, i18n } = useTranslation('translation', {
    i18n: getI18n(),
    useSuspense: false,
  })
  const lookName = useSavedLookName()
  const locale = i18n.language
  const { busy, detail, picker } = state
  if (!detail) return null

  return (
    <div className="space-y-3">
      <div>
        <h3 className="font-semibold text-ink">{detail.destination.label}</h3>
        <p className="text-sm text-ink-muted">{span(detail.startDate, detail.endDate)}</p>
      </div>
      {!picker && (
        <button
          type="button"
          data-testid="trip-open-packing"
          className={button}
          disabled={busy}
          onClick={() => void plan.openPacking()}
        >
          {t('trips.packing.title')}
        </button>
      )}
      <ol className="space-y-2">
        {detail.days.map(({ date, forecast, savedLookId, savedLook }) => (
          <li
            key={date}
            data-testid={`trip-date-${date}`}
            className="space-y-2 rounded-lg border border-line p-3"
          >
            <h4 className="font-semibold text-ink">
              <time dateTime={date}>{displayDate(date)}</time>
            </h4>
            <p className="text-sm text-ink-muted">
              {forecast
                ? `${t(`commerce.premium.planner.condition.${forecast.condition}`)} · ${formatPlannerTemperature(forecast.lowC, locale, temperatureUnit)}–${formatPlannerTemperature(forecast.highC, locale, temperatureUnit)}`
                : t('trips.forecastUnavailable')}
            </p>
            {savedLookId && (
              <p className="text-sm text-ink">
                {savedLook ? lookName(savedLook) : t('trips.lookSaved')}
              </p>
            )}
            {!picker && (
              <button
                type="button"
                data-testid={`trip-choose-look-${date}`}
                className={button}
                disabled={busy}
                onClick={() => void plan.openPicker(date)}
              >
                {t(savedLookId ? 'trips.changeLook' : 'trips.chooseLook')}
              </button>
            )}
            {picker?.date === date && (
              <div className="space-y-2">
                <p className="text-sm font-semibold text-ink">{t('trips.chooseLook')}</p>
                {picker.looks.length > 0 && (
                  <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {picker.looks.map((look) => (
                      <li key={look.id}>
                        <button
                          type="button"
                          data-testid={`trip-look-${look.id}`}
                          className={`${button} block w-full text-left`}
                          disabled={busy}
                          onClick={() => void plan.chooseLook(look.id)}
                        >
                          <LooksCollage cells={savedLookCells(look)} />
                          <span className="mt-2 block break-words">{lookName(look)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {!busy && !state.error && picker.looks.length === 0 && (
                  <p className="text-sm text-ink-muted">{t('trips.noLooks')}</p>
                )}
                {picker.nextOffset !== null && !busy && (
                  <button
                    type="button"
                    className={button}
                    onClick={() => void plan.moreLooks()}
                  >
                    {t(picker.nextOffset === 0 ? 'trips.retry' : 'trips.moreLooks')}
                  </button>
                )}
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={plan.back}
                >
                  {t('trips.cancel')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

function TripPacking({
  state: { detail, packing, busy, error, saved },
  plan,
}: {
  state: ReturnType<TripsPlan['getSnapshot']>
  plan: TripsPlan
}) {
  const { t, i18n } = useTranslation('translation', {
    i18n: getI18n(),
    useSuspense: false,
  })
  const samples = getGuestPreviewStrings(i18n.language)
  const groupId = useId()
  const errorMessage =
    error === 'packingConflict'
      ? t('trips.packing.conflict')
      : error === 'packingSave'
        ? t('trips.packing.saveError')
        : t('trips.packing.readError')

  if (!detail) return null

  return (
    <div data-testid="trip-packing" className="space-y-3">
      <h3 className="font-semibold text-ink">{t('trips.packing.title')}</h3>
      {(['garment', 'catalog'] as const).map((kind) => {
        const items = packing?.filter((item) => item.kind === kind)
        if (!items?.length) return null
        return (
          <div
            key={kind}
            role="group"
            aria-labelledby={`${groupId}-${kind}`}
            className="space-y-1 rounded-lg border border-line p-3"
          >
            <h4 id={`${groupId}-${kind}`} className="px-1 text-sm font-semibold text-ink">
              {t(kind === 'garment' ? 'trips.packing.closet' : 'trips.packing.catalog')}
            </h4>
            {items.map((item, index) => {
              const category = t(
                `commerce.premium.planner.garmentCategory.${item.category}`
              )
              const catalogItem =
                kind === 'catalog' &&
                SAMPLE_CATALOG.garments.find(({ id }) => id === item.itemId)
              const label =
                item.label?.trim() ||
                (catalogItem ? sampleGarmentText(catalogItem, samples).name : null)
              const categoryId = `${groupId}-${kind}-${index}`
              return (
                <label
                  key={item.itemId}
                  className="flex min-h-touch items-center gap-3 rounded-md px-1 py-1 text-sm text-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-essential has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-focus"
                >
                  <input
                    type="checkbox"
                    className="h-5 w-5 shrink-0 accent-inverse aria-disabled:opacity-60"
                    checked={item.checked}
                    aria-disabled={busy}
                    aria-label={label || category}
                    aria-describedby={label ? categoryId : undefined}
                    onClick={(event) => {
                      if (busy) event.preventDefault()
                    }}
                    onChange={(event) => {
                      if (!busy)
                        void plan.updatePacking(item, event.currentTarget.checked)
                    }}
                  />
                  <span className="min-w-0 break-words">
                    <span className="block">{label || category}</span>
                    {label && (
                      <span id={categoryId} className="block text-ink-muted">
                        {category}
                      </span>
                    )}
                  </span>
                </label>
              )
            })}
          </div>
        )
      })}
      {packing?.length === 0 && (
        <p className="text-sm text-ink-muted">{t('trips.packing.empty')}</p>
      )}
      {busy && (
        <p role="status" className="text-sm text-ink-muted">
          {t(packing ? 'trips.packing.saving' : 'trips.packing.loading')}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-ink-muted">
          {t('trips.packing.saved')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-ink">
          {errorMessage}
        </p>
      )}
      {error && packing === null && (
        <button type="button" className={button} onClick={() => void plan.openPacking()}>
          {t('trips.retry')}
        </button>
      )}
    </div>
  )
}

function TripSummaries({
  plan,
  trips,
  nextCursor,
  busy,
  span,
}: Pick<ReturnType<TripsPlan['getSnapshot']>, 'trips' | 'nextCursor' | 'busy'> & {
  plan: TripsPlan
  span: (start: string, end: string) => string
}) {
  const { t } = useTranslation('translation', { i18n: getI18n(), useSuspense: false })
  return (
    <>
      {trips.length > 0 && (
        <ul className="space-y-2">
          {trips.map((trip) => (
            <li key={trip.id}>
              <button
                type="button"
                aria-label={trip.destination.label}
                aria-describedby={`trip-range-${trip.id}`}
                className={`${button} w-full flex-col items-start`}
                onClick={() => void plan.openTrip(trip.id)}
              >
                <span>{trip.destination.label}</span>
                <span id={`trip-range-${trip.id}`} className="font-normal text-ink-muted">
                  {span(trip.startDate, trip.endDate)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {nextCursor && (
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => void plan.moreTrips()}
        >
          {t('trips.moreTrips')}
        </button>
      )}
      <button
        type="button"
        data-testid="trips-new"
        className={primary}
        onClick={() => void plan.newTrip()}
      >
        {t('trips.new')}
      </button>
    </>
  )
}

function TripDraft({
  locations,
  draft,
  busy,
  error,
  plan,
}: Pick<
  ReturnType<TripsPlan['getSnapshot']>,
  'locations' | 'draft' | 'busy' | 'error'
> & {
  plan: TripsPlan
}) {
  const { t } = useTranslation('translation', { i18n: getI18n(), useSuspense: false })
  const destinationRef = useRef<HTMLSelectElement>(null)
  const hasLocations = locations.length > 0
  useEffect(() => {
    if (hasLocations) destinationRef.current?.focus()
  }, [hasLocations])
  return (
    <>
      {hasLocations && draft && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            void plan.createTrip(draft)
          }}
        >
          <label className="block space-y-1 text-sm font-semibold text-ink">
            <span>{t('trips.destination')}</span>
            <select
              ref={destinationRef}
              name="locationId"
              value={draft.locationId}
              onChange={(event) =>
                plan.updateDraft({ locationId: event.currentTarget.value })
              }
              className={field}
              disabled={busy}
            >
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.label}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block min-w-0 space-y-1 text-sm font-semibold text-ink">
              <span>{t('trips.startDate')}</span>
              <input
                name="startDate"
                value={draft.startDate}
                onChange={(event) =>
                  plan.updateDraft({ startDate: event.currentTarget.value })
                }
                data-testid="trip-start-date"
                type="date"
                className={field}
                required
                disabled={busy}
              />
            </label>
            <label className="block min-w-0 space-y-1 text-sm font-semibold text-ink">
              <span>{t('trips.endDate')}</span>
              <input
                name="endDate"
                value={draft.endDate}
                onChange={(event) =>
                  plan.updateDraft({ endDate: event.currentTarget.value })
                }
                data-testid="trip-end-date"
                type="date"
                className={field}
                required
                disabled={busy}
              />
            </label>
          </div>
          <button
            type="submit"
            data-testid="trip-create"
            className={primary}
            disabled={busy}
          >
            {t('trips.create')}
          </button>
        </form>
      )}
      {!busy && !hasLocations && error === 'request' && (
        <button type="button" className={button} onClick={() => void plan.newTrip()}>
          {t('trips.retry')}
        </button>
      )}
      {!busy && !error && (
        <Link href={SET_CITY_FROM_PLANNER} className={button}>
          {t('trips.addDestination')}
        </Link>
      )}
    </>
  )
}
