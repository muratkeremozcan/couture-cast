// Learning path Step 79: Lookbook with shuffle and pinned pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-79-lookbook-with-shuffle-and-pinned-pieces
// Step 80 verifies that a superseded request cannot replace the current ideas.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-80-ai-written-look-ideas
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-98-keep-weather-in-looks-ideas-without-the-full-ritual
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ResponseError } from '@couture/api-client'
import {
  createMemberLookbook,
  createStyleProfileStore,
  memberLookbookDraftKey,
  type SampleWeatherKey,
} from '@couture/utils'
import type { LookIdeasResponse } from '@couture/api-client/contracts/http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as SavedLooksModule from '../../../lib/saved-looks'
import type * as SessionModule from '../../../lib/use-web-session'
import { SavedLookRequestError } from '../../../lib/saved-looks'
import { UNVERIFIED_BEARER_OWNER } from '../../../lib/use-web-session'
import { SaveFeedbackProvider } from '../save-feedback'
import { MemberLookbook } from './member-lookbook'

type CreateLook = typeof SavedLooksModule.createSavedLookFromWeb
type SaveReceipt = Pick<Awaited<ReturnType<CreateLook>>, 'id' | 'revision'>

const api = vi.hoisted(() => ({
  weather:
    vi.fn<
      (
        token: string,
        signal: AbortSignal
      ) => Promise<{ temperature: number; condition: string } | null>
    >(),
  generate: vi.fn(),
  retryable: vi.fn<(matches: boolean) => void>(),
  recheck: vi.fn<() => Promise<void> | undefined>(),
  create: vi.fn<(...args: Parameters<CreateLook>) => Promise<SaveReceipt>>(),
  remove: vi.fn(),
  notify: vi.fn(),
  push: vi.fn(),
  owner: 'lookbook-fixture-owner',
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: api.push }) }))
vi.mock('../../../lib/ritual', () => ({ getRitualCurrentWeatherFromWeb: api.weather }))
vi.mock('../../../lib/api-client', () => ({
  createWebApiClient: () => ({ apiV1PersonalizationLookIdeasPost: api.generate }),
}))
vi.mock('../../../lib/saved-looks', async (importOriginal) => ({
  ...(await importOriginal<typeof SavedLooksModule>()),
  createSavedLookFromWeb: api.create,
  deleteSavedLookFromWeb: api.remove,
  notifySavedLooksChanged: api.notify,
}))
vi.mock('../../../lib/use-web-session', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionModule>()),
  currentWebStyleScope: () => api.owner,
  captureWebStyleBearer: (scope: string) =>
    scope === api.owner
      ? scope === SECOND
        ? 'second-fixture-bearer'
        : 'fixture-bearer'
      : null,
  readAsMember: async (
    _owner: string,
    read: () => Promise<unknown>,
    shouldRetry: (error: unknown) => boolean
  ) => {
    try {
      return await read()
    } catch (error) {
      const retry = shouldRetry(error)
      api.retryable(retry)
      const recheck = retry ? api.recheck() : undefined
      if (!recheck) throw error
      await recheck
      return read()
    }
  },
}))

const OWNER = 'lookbook-fixture-owner'
const SECOND = 'lookbook-second-owner'
const STORAGE_KEY = memberLookbookDraftKey(OWNER)
const SAVED = { id: 'saved-look-1', revision: 3 }

const styleStore = createStyleProfileStore(
  () => api.owner,
  () =>
    Promise.resolve({ mood: null, palette: null, texture: null, fit: null, avoid: [] })
)

function editor(owner = OWNER) {
  return (
    <SaveFeedbackProvider>
      <MemberLookbook
        key={owner}
        owner={owner}
        scope={owner}
        style={{
          scope: owner,
          profile: null,
          day: null,
          saving: false,
          status: 'ready',
          store: styleStore,
        }}
      />
    </SaveFeedbackProvider>
  )
}

const pin = () => screen.getByTestId('lookbook-pin-shoes')
const save = () => screen.getByTestId('lookbook-save')
const card = () => screen.getByTestId('looks-idea-card-current')

function describeWeather(weather: SampleWeatherKey, description: string) {
  return createMemberLookbook(weather)
    .map(({ result }) => ({ lookId: result.look!.id, description }))
    .reverse()
}

function moodLabels() {
  return within(screen.getByTestId('lookbook-mood-row'))
    .getAllByRole('button')
    .map((button) => button.textContent)
}

function pieceIds() {
  return within(card())
    .getAllByTestId(/^lookbook-piece-/)
    .map((piece) => piece.getAttribute('data-piece-id'))
}

async function openEditor() {
  const view = render(editor())
  await screen.findByTestId('member-lookbook')
  await waitFor(() => expect(api.generate).toHaveBeenCalled())
  return view
}

function clickStatusAction(name: string) {
  fireEvent.click(
    within(screen.getByTestId('status-feedback-bar')).getByRole('button', { name })
  )
}

beforeEach(() => {
  api.owner = OWNER
  api.weather.mockReset().mockResolvedValue({ temperature: 22, condition: 'clear' })
  api.create.mockReset().mockResolvedValue(SAVED)
  api.remove.mockReset().mockResolvedValue(undefined)
  api.generate.mockReset().mockResolvedValue({ data: null })
  api.retryable.mockClear()
  api.recheck.mockReset()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
})

afterEach(() => {
  localStorage.removeItem(STORAGE_KEY)
  localStorage.removeItem(memberLookbookDraftKey(SECOND))
})

describe('CC-7.22 web lookbook save and draft boundaries', () => {
  it('keeps the draft on a failed write, retries once with the same key, and confirms the saved look', async () => {
    api.create.mockRejectedValueOnce(new SavedLookRequestError('Unavailable', 503))
    await openEditor()
    fireEvent.click(pin())
    expect(pin()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(save())
    await waitFor(() => expect(save()).toHaveAttribute('data-save-state', 'failed'))
    expect(pin()).toHaveAttribute('aria-pressed', 'true')
    expect(api.notify).not.toHaveBeenCalled()

    clickStatusAction('Retry')
    await waitFor(() => expect(save()).toHaveAttribute('data-save-state', 'saved'))
    expect(pin()).toHaveAttribute('aria-pressed', 'false')
    expect(api.create).toHaveBeenCalledTimes(2)
    const [first, second] = api.create.mock.calls
    expect(first?.[0]).toMatchObject({ source: 'home_sample', weather: 'warm-dry' })
    expect(first?.[1]?.accessToken).toBe('fixture-bearer')
    expect(first?.[1]?.idempotencyKey).toMatch(/\S/)
    expect(second).toEqual(first)
    expect(api.notify).toHaveBeenCalledExactlyOnceWith(OWNER)

    clickStatusAction('View')
    expect(api.push).toHaveBeenCalledExactlyOnceWith('/looks/saved/saved-look-1')
  })

  it('retries a conflict with a new key and accepts a look already removed during Undo', async () => {
    api.create.mockRejectedValueOnce(new SavedLookRequestError('Conflict', 409))
    api.remove.mockRejectedValueOnce(new SavedLookRequestError('Gone', 404))
    await openEditor()
    fireEvent.click(save())
    await waitFor(() => expect(save()).toHaveAttribute('data-save-state', 'failed'))
    clickStatusAction('Retry')
    await waitFor(() => expect(save()).toHaveAttribute('data-save-state', 'saved'))
    expect(screen.getByTestId('lookbook-reset')).toBeDisabled()
    expect(api.create).toHaveBeenCalledTimes(2)
    const keys = api.create.mock.calls.map(([, options]) => options?.idempotencyKey)
    expect(keys).toEqual([expect.any(String), expect.any(String)])
    expect(keys[1]).not.toBe(keys[0])
    expect(
      within(screen.getByTestId('status-feedback-bar')).getByRole('button', {
        name: 'View',
      })
    ).toBeEnabled()

    clickStatusAction('Undo')
    await waitFor(() => expect(save()).toHaveAttribute('data-save-state', 'idle'))
    expect(api.remove).toHaveBeenCalledExactlyOnceWith(
      SAVED.id,
      '"saved-look:saved-look-1:3"',
      expect.objectContaining({ accessToken: 'fixture-bearer' })
    )
    expect(api.notify.mock.calls).toEqual([[OWNER], [OWNER]])
  })

  it('keeps the confirmed look and reports a failed Undo', async () => {
    api.remove.mockRejectedValueOnce(new SavedLookRequestError('Unavailable', 503))
    await openEditor()
    fireEvent.click(save())
    await waitFor(() => expect(save()).toHaveAttribute('data-save-state', 'saved'))
    clickStatusAction('Undo')
    await waitFor(() =>
      expect(screen.getByTestId('status-feedback-bar')).toHaveTextContent(
        'Could not save. Try again.'
      )
    )
    expect(save()).toHaveAttribute('data-save-state', 'saved')
    expect(api.notify).toHaveBeenCalledTimes(1)
    expect(api.remove).toHaveBeenCalledTimes(1)
  })

  it('uses mild and dry on a missing forecast and keeps the editor usable without storage', async () => {
    api.weather.mockResolvedValueOnce(null)
    await openEditor()
    expect(screen.getByTestId('lookbook-weather-reason')).toHaveTextContent(
      /outer layer|mild/i
    )
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage disabled')
    })
    try {
      fireEvent.click(pin())
      expect(pin()).toHaveAttribute('aria-pressed', 'true')
      fireEvent.click(screen.getByTestId('lookbook-reset'))
      expect(pin()).toHaveAttribute('aria-pressed', 'false')
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    } finally {
      write.mockRestore()
    }
  })

  it('discards an in-flight saved response after switching members', async () => {
    let resolve!: (record: typeof SAVED) => void
    const pending = new Promise<typeof SAVED>((accept) => {
      resolve = accept
    })
    api.create.mockReturnValueOnce(pending)
    const view = await openEditor()
    fireEvent.click(pin())
    fireEvent.click(save())
    await waitFor(() => expect(save()).toHaveAttribute('data-save-state', 'saving'))
    expect(api.create).toHaveBeenCalledTimes(1)
    const previous = localStorage.getItem(STORAGE_KEY)

    api.owner = SECOND
    view.rerender(editor(SECOND))
    await act(async () => {
      resolve(SAVED)
      await pending
    })
    await screen.findByTestId('member-lookbook')
    expect(pin()).toHaveAttribute('aria-pressed', 'false')
    expect(save()).toHaveAttribute('data-save-state', 'idle')
    expect(api.notify).not.toHaveBeenCalled()
    expect(localStorage.getItem(STORAGE_KEY)).toBe(previous)
    expect(localStorage.getItem(memberLookbookDraftKey(SECOND))).toBeNull()
  })

  it('refreshes forecast on focus after visibility returns', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    render(editor())
    expect(api.weather).not.toHaveBeenCalled()
    expect(screen.getByTestId('member-lookbook')).toBeVisible()
    expect(screen.getByTestId('lookbook-weather-reason')).toHaveTextContent(
      /outer layer|mild/i
    )
    expect(api.generate).not.toHaveBeenCalled()

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(api.weather).toHaveBeenCalledTimes(1))

    api.weather.mockResolvedValueOnce({ temperature: 16, condition: 'rain' })
    fireEvent(window, new Event('focus'))
    await waitFor(() =>
      expect(screen.getByTestId('lookbook-weather-reason')).toHaveTextContent(/rain/i)
    )
    expect(api.weather).toHaveBeenCalledTimes(2)
  })

  it('98-WEB-001 cancels the retired member forecast and keeps the next member ranking', async () => {
    const retired = Promise.withResolvers<Awaited<ReturnType<typeof api.weather>>>()
    api.weather.mockReturnValueOnce(retired.promise)
    const view = render(editor())
    await waitFor(() => expect(api.weather).toHaveBeenCalledTimes(1))
    const [originalBearer, originalSignal] = api.weather.mock.calls[0]!
    expect(originalBearer).toBe('fixture-bearer')
    expect(originalSignal.aborted).toBe(false)

    api.owner = SECOND
    view.rerender(editor(SECOND))
    await waitFor(() => expect(api.weather).toHaveBeenCalledTimes(2))
    expect(api.weather.mock.calls[1]?.[0]).toBe('second-fixture-bearer')
    expect(originalSignal.aborted).toBe(true)
    await waitFor(() => expect(api.generate).toHaveBeenCalledTimes(1))
    expect(api.generate.mock.calls[0]?.[0]).toMatchObject({
      lookIdeasInput: { weather: 'warm-dry' },
    })
    const reason = screen.getByTestId('lookbook-weather-reason')
    const warmLook = createMemberLookbook('warm-dry')[0]!.result.look!.id
    expect(reason).toHaveTextContent(/warm enough/i)
    expect(card()).toHaveAttribute('data-look-id', warmLook)

    await act(async () => {
      retired.resolve({ temperature: 12, condition: 'rain' })
      await retired.promise
    })
    expect(reason).toHaveTextContent(/warm enough/i)
    expect(card()).toHaveAttribute('data-look-id', warmLook)
    expect(api.generate).toHaveBeenCalledTimes(1)
  })

  it('98-WEB-002 settles weather while a same-member credential recheck is parked', async () => {
    const recheck = Promise.withResolvers<void>()
    api.recheck.mockReturnValueOnce(recheck.promise)
    api.weather.mockRejectedValueOnce(
      new ResponseError(new Response(null, { status: 401 }))
    )
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    try {
      render(editor())
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(api.recheck).toHaveBeenCalledTimes(1)
      expect(api.weather).toHaveBeenCalledTimes(1)
      const [, signal] = api.weather.mock.calls[0]!

      await act(() => vi.advanceTimersByTimeAsync(15_999))
      expect(signal.aborted).toBe(false)
      expect(api.generate).not.toHaveBeenCalled()

      await act(() => vi.advanceTimersByTimeAsync(1))
      expect(signal.aborted).toBe(true)
      expect(api.generate).toHaveBeenCalledTimes(1)
      expect(api.generate.mock.calls[0]?.[0]).toMatchObject({
        lookIdeasInput: { weather: 'mild-dry' },
      })

      await act(async () => {
        recheck.resolve()
        await recheck.promise
      })
      expect(api.weather).toHaveBeenCalledTimes(1)
      expect(api.generate).toHaveBeenCalledTimes(1)
    } finally {
      recheck.resolve()
      vi.useRealTimers()
    }
  })

  it('syncs the same owner’s stored draft across tabs and ignores other storage keys', async () => {
    await openEditor()
    const active = screen.getByTestId('lookbook-mood-active')
    expect(active).toHaveAttribute('aria-pressed', 'false')
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ mood: 'active', looks: {} }))
    fireEvent(
      window,
      new StorageEvent('storage', { key: memberLookbookDraftKey(SECOND) })
    )
    expect(active).toHaveAttribute('aria-pressed', 'false')
    fireEvent(window, new StorageEvent('storage', { key: STORAGE_KEY }))
    expect(active).toHaveAttribute('aria-pressed', 'true')
    localStorage.removeItem(STORAGE_KEY)
    fireEvent(window, new StorageEvent('storage', { key: null }))
    expect(active).toHaveAttribute('aria-pressed', 'false')
  })

  it('lets a fixture bearer edit for the session without writing a device draft', async () => {
    api.owner = UNVERIFIED_BEARER_OWNER
    const write = vi.spyOn(Storage.prototype, 'setItem')
    render(editor(UNVERIFIED_BEARER_OWNER))
    await screen.findByTestId('member-lookbook')
    fireEvent.click(pin())
    expect(pin()).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('lookbook-shuffle'))
    expect(pin()).toHaveAttribute('aria-pressed', 'true')
    expect(write).not.toHaveBeenCalled()
  })

  it('keeps a newer forecast ranking when generation for the previous weather arrives late', async () => {
    const older = Promise.withResolvers<LookIdeasResponse>()
    const newer = Promise.withResolvers<LookIdeasResponse>()
    const oldWeather = 'warm-dry'
    const newWeather = 'mild-rainy'
    const oldDescription = 'A simple mix for a warm day.'
    const newDescription = 'A polished mix for a rainy day.'
    api.generate.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    await openEditor()

    api.weather.mockResolvedValueOnce({ temperature: 16, condition: 'rain' })
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(api.generate).toHaveBeenCalledTimes(2))
    await act(async () => {
      newer.resolve({ data: describeWeather(newWeather, newDescription) })
      await newer.promise
    })
    const description = await screen.findByTestId('lookbook-ai-description')
    expect(description).toHaveTextContent(newDescription)

    await act(async () => {
      older.resolve({ data: describeWeather(oldWeather, oldDescription) })
      await older.promise
    })
    expect(description).toHaveTextContent(newDescription)
    expect(screen.queryByTestId('lookbook-new-ideas')).toBeNull()
  })

  it('offers a valid ranking after an edit and applies it without changing pieces or pins', async () => {
    const response = Promise.withResolvers<LookIdeasResponse>()
    const text = 'A polished mix for a warm day.'
    api.generate.mockReturnValueOnce(response.promise)
    await openEditor()
    const selected = card().getAttribute('data-look-id')
    expect(moodLabels()).toEqual(['Chic', 'Sporty', 'Cozy'])
    fireEvent.click(pin())
    const original = pieceIds()
    fireEvent.click(screen.getByTestId('lookbook-shuffle'))
    const edited = pieceIds()
    expect(edited).not.toEqual(original)

    await act(async () => {
      response.resolve({ data: describeWeather('warm-dry', text) })
      await response.promise
    })
    const apply = await screen.findByRole('button', { name: 'New ideas ready' })
    expect(card()).toHaveAttribute('data-look-id', selected)
    expect(moodLabels()).toEqual(['Chic', 'Sporty', 'Cozy'])
    expect(pieceIds()).toEqual(edited)
    expect(screen.queryByTestId('lookbook-ai-description')).toBeNull()
    fireEvent.click(apply)

    expect(card()).toHaveAttribute('data-look-id', selected)
    expect(moodLabels()).toEqual(['Cozy', 'Sporty', 'Chic'])
    expect(screen.getByTestId('lookbook-ai-description')).toHaveTextContent(text)
    expect(pin()).toHaveAttribute('aria-pressed', 'true')
    expect(pieceIds()).toEqual(edited)
    expect(screen.queryByTestId('lookbook-new-ideas')).toBeNull()
  })

  it('keeps restored drafts and a newly opened style control in review mode', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ mood: 'active', looks: {} }))
    api.generate.mockResolvedValue({
      data: describeWeather('warm-dry', 'A sporty mix for a warm day.'),
    })
    const restored = await openEditor()
    expect(await screen.findByTestId('lookbook-new-ideas')).toBeVisible()
    expect(screen.getByTestId('lookbook-mood-active')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    restored.unmount()
    localStorage.removeItem(STORAGE_KEY)

    const response = Promise.withResolvers<LookIdeasResponse>()
    api.generate.mockClear().mockReturnValueOnce(response.promise)
    await openEditor()
    fireEvent.click(screen.getByTestId('style-day-open'))
    await act(async () => {
      response.resolve({
        data: describeWeather('warm-dry', 'A cozy mix for a warm day.'),
      })
      await response.promise
    })
    expect(await screen.findByTestId('lookbook-new-ideas')).toBeVisible()
    expect(screen.getByTestId('lookbook-mood-chic')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.queryByTestId('lookbook-ai-description')).toBeNull()
  })

  it('drops an outgoing member ranking and keeps the new member’s fallback on an auth error', async () => {
    const older = Promise.withResolvers<LookIdeasResponse>()
    api.generate.mockReturnValueOnce(older.promise)
    const view = await openEditor()
    api.generate.mockRejectedValueOnce(
      new ResponseError(new Response(null, { status: 401 }))
    )
    api.owner = SECOND
    view.rerender(editor(SECOND))
    await waitFor(() => expect(api.retryable).toHaveBeenCalledWith(true))
    expect(api.generate).toHaveBeenCalledTimes(2)

    await act(async () => {
      older.resolve({
        data: describeWeather('warm-dry', 'A relaxed mix for a warm day.'),
      })
      await older.promise
    })
    expect(screen.getByTestId('lookbook-mood-chic')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.queryByTestId('lookbook-ai-description')).toBeNull()
    expect(screen.queryByTestId('lookbook-new-ideas')).toBeNull()
  })
})
