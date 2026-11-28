'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import {
  abortError,
  createTripsClient,
  ResponseError,
  TripsPlan,
} from '@couture/api-client'
import { tripDateTimestamp } from '@couture/api-client/contracts/http'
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

export function TripsSection() {
  const scope = useWebStyleScope()
  return scope ? <MemberTrips key={scope} scope={scope} /> : null
}

function MemberTrips({ scope }: { scope: string }) {
  const { t, i18n } = useTranslation('translation', {
    i18n: getI18n(),
    useSuspense: false,
  })
  const locale = i18n.language
  const lookName = useSavedLookName()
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

  if (state.access === 'denied' || state.access === 'loading') return null
  const { busy, detail, picker } = state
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
      <h2 id="trips-heading" className="text-lg font-semibold text-ink">
        {t('trips.title')}
      </h2>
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
      {state.view !== 'list' && !picker && (
        <button type="button" className={button} disabled={busy} onClick={plan.back}>
          {t('trips.back')}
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
      {detail && (
        <div className="space-y-3">
          <div>
            <h3 className="font-semibold text-ink">{detail.destination.label}</h3>
            <p className="text-sm text-ink-muted">
              {span(detail.startDate, detail.endDate)}
            </p>
          </div>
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
                    ? `${t(`commerce.premium.planner.condition.${forecast.condition}`)} · ${formatPlannerTemperature(forecast.lowC, locale)}–${formatPlannerTemperature(forecast.highC, locale)}`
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
                    <p className="text-sm font-semibold text-ink">
                      {t('trips.chooseLook')}
                    </p>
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
                              <span className="mt-2 block break-words">
                                {lookName(look)}
                              </span>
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
      )}
      {state.error && (
        <p role="alert" className="text-sm text-ink">
          {t(state.error === 'dates' ? 'trips.dateError' : 'trips.error')}
        </p>
      )}
      {busy && (
        <p role="status" className="text-sm text-ink-muted">
          {t('trips.loading')}
        </p>
      )}
      {state.saved && (
        <p role="status" className="sr-only">
          {t('trips.lookSaved')}
        </p>
      )}
    </section>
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
