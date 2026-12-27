// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17: the web deletion screen, the public page, the status page and the Account row.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { run as runAxe } from 'axe-core'
import type * as ApiClient from '@couture/api-client'
import type * as NextNavigation from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getI18n } from '../../i18n'
import { PublicAccountDeletion } from '../account-deletion/public-account-deletion'
import { AccountDeletionStatus } from '../account-deletion/status/account-deletion-status'
import { AccountDeletionScreen } from './account-deletion'
import { AccountDeletionRow } from './account-deletion-row'

const RECEIPT = {
  reference: '3f0b5a54-7a53-4e6e-9f43-0d3b4a1c9b11',
  state: 'in_progress' as const,
  requestedAt: '2026-12-26T12:00:00.000Z',
  completeBy: '2027-01-02T12:00:00.000Z',
  completedAt: null,
}
const EMAIL = 'member@synthetic.test'

const calls = vi.hoisted(() => ({
  notice: vi.fn(),
  submit: vi.fn(),
  status: vi.fn(),
  send: vi.fn(),
  verify: vi.fn(),
  end: vi.fn(),
  pending: vi.fn(() => false),
  remember: vi.fn(),
  recover: vi.fn(),
  forget: vi.fn(),
  session: {
    status: 'signed_in',
    owner: 'member-a' as string | null,
    retry: () => undefined,
  },
  createClient: vi.fn((options: unknown) => options),
}))
vi.mock('@couture/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  fetchAccountDeletionNotice: calls.notice,
  submitAccountDeletion: calls.submit,
  readAccountDeletionStatus: calls.status,
}))
vi.mock('../../lib/api-client', () => ({ createWebApiClient: calls.createClient }))
vi.mock('../../lib/use-web-session', () => ({
  currentWebSessionBearer: () => 'member-bearer',
  useMemberSession: () => calls.session,
}))
vi.mock('../../lib/web-session', () => ({
  WebSignInError: class extends Error {
    constructor(readonly reason: string) {
      super(reason)
    }
  },
  sendWebDeletionCode: calls.send,
  verifyWebDeletionCode: calls.verify,
  endDeletedWebSession: calls.end,
}))
vi.mock('../../lib/pending-deletion', () => ({
  hasPendingDeletion: () => calls.pending(),
  rememberPendingDeletion: calls.remember,
  recoverWebDeletion: calls.recover,
  forgetPendingDeletion: calls.forget,
}))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NextNavigation>()),
  usePathname: () => '/settings/account/delete',
  useRouter: () => ({
    back: vi.fn(),
    replace: vi.fn(),
    push: vi.fn(),
    prefetch: vi.fn(),
  }),
}))

const user = userEvent.setup()
const codeError = async (reason: string) => {
  const { WebSignInError } = await import('../../lib/web-session')
  return new WebSignInError(reason as 'code_invalid', reason)
}
const confirmButton = () => screen.getByTestId('account-deletion-confirm')

async function openCodeStep() {
  const view = render(<AccountDeletionScreen />)
  await user.click(await screen.findByTestId('account-deletion-continue'))
  await screen.findByLabelText('6-digit code')
  return view
}

async function enterCode(code = '123456') {
  await user.clear(screen.getByLabelText('6-digit code'))
  await user.type(screen.getByLabelText('6-digit code'), code)
  await user.click(confirmButton())
}

async function expectAccessible(container: HTMLElement) {
  const { violations } = await runAxe(container, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  })
  expect(violations.map(({ id, nodes }) => [id, nodes.map((n) => n.html)])).toEqual([])
}

beforeEach(async () => {
  await getI18n().changeLanguage('en-US')
  window.history.replaceState(null, '', '/')
  calls.session = { status: 'signed_in', owner: 'member-a', retry: () => undefined }
  for (const mock of [
    calls.notice,
    calls.submit,
    calls.status,
    calls.send,
    calls.verify,
    calls.end,
    calls.createClient,
    calls.pending,
    calls.remember,
    calls.recover,
    calls.forget,
  ])
    mock.mockReset()
  calls.createClient.mockImplementation((options) => options)
  calls.notice.mockResolvedValue({ kind: 'none' })
  calls.send.mockResolvedValue(EMAIL)
  calls.verify.mockResolvedValue({ accessToken: 'coded-bearer', principal: 'auth-a' })
  calls.submit.mockResolvedValue({ kind: 'accepted', receipt: RECEIPT })
  calls.end.mockResolvedValue(undefined)
  calls.pending.mockReturnValue(false)
  calls.remember.mockReturnValue(true)
  calls.recover.mockResolvedValue(null)
})

describe('Account row (Story 8.17 AC1)', () => {
  it('[8.17-WEB-01] opens the deletion screen for a signed-in member only', () => {
    const { rerender } = render(<AccountDeletionRow />)
    expect(screen.getByTestId('account-delete-row')).toHaveAttribute(
      'href',
      '/settings/account/delete'
    )
    calls.session = { status: 'signed_out', owner: null, retry: () => undefined }
    rerender(<AccountDeletionRow />)
    expect(screen.queryByTestId('account-delete-row')).toBeNull()
  })
})

describe('deletion screen (Story 8.17)', () => {
  it('[8.17-WEB-02] explains first and changes nothing until a code is confirmed', async () => {
    const { container } = render(<AccountDeletionScreen />)
    await screen.findByTestId('account-deletion-continue')
    expect(screen.getByTestId('account-deletion-timing')).toHaveTextContent(
      'within 7 days'
    )
    expect(screen.getByTestId('account-deletion-timing')).toHaveTextContent(
      'The law can require us to keep an item for longer'
    )
    expect(screen.getByRole('region', { name: 'What we delete' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'What we keep, and why' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/settings/account'
    )
    expect(calls.send).not.toHaveBeenCalled()
    expect(calls.submit).not.toHaveBeenCalled()
    await expectAccessible(container)
  })

  it('[8.17-WEB-03] one button proves the code, deletes, signs out and shows the link', async () => {
    const { container } = await openCodeStep()
    expect(screen.getByTestId('account-deletion-code-form')).toHaveTextContent(EMAIL)
    expect(screen.getByLabelText('6-digit code')).toHaveFocus()
    await expectAccessible(container)
    await enterCode('123 456')

    const receipt = await screen.findByTestId('account-deletion-receipt')
    expect(calls.verify).toHaveBeenCalledWith(EMAIL, '123456')
    expect(calls.createClient).toHaveBeenLastCalledWith({ accessToken: 'coded-bearer' })
    expect(calls.end).toHaveBeenCalledWith('auth-a', 'member-a')
    await waitFor(() => expect(calls.forget).toHaveBeenCalled())
    expect(receipt).toHaveTextContent('January 2, 2027')
    expect(receipt).toHaveTextContent('The law can require us to keep an item for longer')
    expect(receipt.contains(document.activeElement)).toBe(true)
    expect(screen.getByTestId('account-deletion-status-link')).toHaveAttribute(
      'href',
      `${window.location.origin}/account-deletion/status#${RECEIPT.reference}`
    )
    expect(screen.queryByTestId('app-top-bar-back')).toBeNull()
    await expectAccessible(container)
  })

  it('[8.17-WEB-04] keeps the final screen after the session it ended is gone', async () => {
    const { rerender } = await openCodeStep()
    let answer!: (value: unknown) => void
    calls.submit.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await enterCode()
    // The server ends the session before its answer arrives.
    calls.session = { status: 'signed_out', owner: null, retry: () => undefined }
    rerender(<AccountDeletionScreen />)
    expect(confirmButton()).toBeDisabled()
    await act(async () => {
      answer({ kind: 'accepted', receipt: RECEIPT })
      await Promise.resolve()
    })
    expect(screen.getByTestId('account-deletion-receipt')).toBeVisible()
  })

  it('[8.17-WEB-05] a wrong code deletes nothing and says so', async () => {
    calls.verify.mockRejectedValueOnce(await codeError('code_invalid'))
    await openCodeStep()
    await enterCode('000000')
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was deleted')
    expect(screen.getByLabelText('6-digit code')).toHaveAttribute('aria-invalid', 'true')
    expect(calls.submit).not.toHaveBeenCalled()
    expect(calls.end).not.toHaveBeenCalled()
  })

  it('[8.17-WEB-06] a repeat after a lost answer reuses the code session and the reference', async () => {
    calls.submit.mockResolvedValueOnce({ kind: 'unavailable' })
    await openCodeStep()
    await enterCode()
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again soon')
    await user.click(confirmButton())
    await screen.findByTestId('account-deletion-receipt')
    expect(calls.verify).toHaveBeenCalledTimes(1)
    const [first, second] = calls.submit.mock.calls.map((call) => call[1] as string)
    expect(first).toMatch(/^[0-9a-f-]{36}$/)
    expect(second).toBe(first)
  })

  it('[8.17-WEB-07] a used reference is replaced once', async () => {
    calls.submit.mockResolvedValueOnce({ kind: 'reference_taken' })
    await openCodeStep()
    await enterCode()
    await screen.findByTestId('account-deletion-receipt')
    const [first, second] = calls.submit.mock.calls.map((call) => call[1] as string)
    expect(second).not.toBe(first)
  })

  it('[8.17-WEB-08] an old code asks for a new one, which is verified afresh', async () => {
    calls.submit.mockResolvedValueOnce({ kind: 'code_required' })
    await openCodeStep()
    await enterCode()
    expect(await screen.findByRole('alert')).toHaveTextContent('more than 10 minutes old')
    await user.click(screen.getByRole('button', { name: 'Send a new code' }))
    expect(calls.send).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(screen.getByLabelText('6-digit code')).toHaveValue(''))
    await enterCode()
    await screen.findByTestId('account-deletion-receipt')
    expect(calls.verify).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['app_store', 'App Store', 'https://apps.apple.com/account/subscriptions'],
    ['play_store', 'Google Play', 'https://play.google.com/store/account/subscriptions'],
  ])('[8.17-WEB-09] a live %s plan needs the tick first', async (store, name, href) => {
    calls.notice.mockResolvedValue({ kind: 'store', store })
    const { container } = render(<AccountDeletionScreen />)
    const plan = await screen.findByTestId('account-deletion-store-plan')
    expect(plan).toHaveTextContent(`Your ${name} subscription is active`)
    expect(
      screen.getByRole('link', { name: `Open ${name} subscriptions` })
    ).toHaveAttribute('href', href)
    expect(screen.getByTestId('account-deletion-continue')).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'I understand' }))
    expect(screen.getByTestId('account-deletion-continue')).toBeEnabled()
    await expectAccessible(container)
  })

  it('[8.17-WEB-10] a website plan says it ends without a refund', async () => {
    calls.notice.mockResolvedValue({ kind: 'web' })
    render(<AccountDeletionScreen />)
    expect(await screen.findByTestId('account-deletion-web-plan')).toHaveTextContent(
      'do not refund'
    )
    expect(screen.getByTestId('account-deletion-continue')).toBeEnabled()
  })

  it('[8.17-WEB-11] never offers Continue while the plan is unknown', async () => {
    calls.notice.mockRejectedValueOnce(new Error('offline'))
    render(<AccountDeletionScreen />)
    expect(await screen.findByRole('alert')).toHaveTextContent('could not load')
    expect(screen.queryByTestId('account-deletion-continue')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('account-deletion-continue')).toBeEnabled()
  })

  it('[8.17-WEB-12] a code that could not be sent keeps the member on the first step', async () => {
    calls.send.mockRejectedValueOnce(await codeError('unavailable'))
    render(<AccountDeletionScreen />)
    await user.click(await screen.findByTestId('account-deletion-continue'))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not send the code')
    expect(screen.queryByTestId('account-deletion-code-form')).toBeNull()
  })

  it('[8.17-WEB-35] writes the reference and the owner down before the request leaves', async () => {
    calls.submit.mockImplementation(() => {
      expect(calls.remember).toHaveBeenCalledTimes(1)
      return Promise.resolve({ kind: 'code_required' })
    })
    await openCodeStep()
    await enterCode()
    await screen.findByRole('alert')
    expect(calls.remember).toHaveBeenCalledWith({
      reference: calls.submit.mock.calls[0]![1] as string,
      owner: 'member-a',
      principal: 'auth-a',
      sentAt: expect.any(Number) as number,
    })
    // Refused: there is nothing to recover.
    expect(calls.forget).toHaveBeenCalledExactlyOnceWith(calls.submit.mock.calls[0]![1])
  })

  it('[8.17-WEB-42] sends nothing when the browser cannot keep the record', async () => {
    calls.remember.mockReturnValueOnce(false)
    await openCodeStep()
    await enterCode()
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(calls.submit).not.toHaveBeenCalled()
    expect(screen.getByTestId('account-deletion-confirm')).toBeEnabled()
  })

  it('[8.17-WEB-36] shows the receipt after a reload lost the answer', async () => {
    calls.session = { status: 'signed_out', owner: null, retry: () => undefined }
    calls.pending.mockReturnValue(true)
    let settle!: (receipt: unknown) => void
    calls.recover.mockReturnValue(new Promise((resolve) => (settle = resolve)))
    render(<AccountDeletionScreen />)
    expect(await screen.findByTestId('account-deletion-loading')).toBeVisible()
    expect(screen.queryByTestId('account-deletion-sign-in')).toBeNull()
    await act(async () => {
      settle(RECEIPT)
      await Promise.resolve()
    })
    expect(screen.getByTestId('account-deletion-receipt')).toBeVisible()
    await waitFor(() => expect(calls.forget).toHaveBeenCalled())
  })

  it('[8.17-WEB-13] a signed-out visitor is sent to sign in and back', () => {
    calls.session = { status: 'signed_out', owner: null, retry: () => undefined }
    render(<AccountDeletionScreen />)
    expect(screen.getByTestId('account-deletion-sign-in')).toHaveAttribute(
      'href',
      '/signin?next=account-deletion'
    )
    expect(calls.notice).not.toHaveBeenCalled()
  })

  it('[8.17-WEB-14] speaks the member’s language', async () => {
    await getI18n().changeLanguage('de-DE')
    render(<AccountDeletionScreen />)
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'Konto löschen'
    )
  })
})

describe('public deletion page (Story 8.17 AC15)', () => {
  it('[8.17-WEB-15] names the app and developer and puts the button first', async () => {
    calls.session = { status: 'signed_out', owner: null, retry: () => undefined }
    const { container } = render(<PublicAccountDeletion />)
    const main = screen.getByRole('main')
    expect(main.firstElementChild).toBe(
      screen.getByTestId('public-account-deletion-start')
    )
    expect(main.firstElementChild).toHaveAttribute(
      'href',
      '/signin?next=account-deletion'
    )
    expect(main).toHaveTextContent('CoutureCast is made by Murat K Ozcan')
    expect(screen.getByRole('region', { name: 'What we delete' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'What we keep, and why' })).toBeVisible()
    await expectAccessible(container)
  })

  it('[8.17-WEB-16] takes a signed-in member straight to the deletion screen', () => {
    render(<PublicAccountDeletion />)
    expect(screen.getByTestId('public-account-deletion-start')).toHaveAttribute(
      'href',
      '/settings/account/delete'
    )
  })
})

describe('deletion status page (Story 8.17 AC14)', () => {
  const at = (hash: string) =>
    window.history.replaceState(null, '', `/account-deletion/status${hash}`)
  const { state, requestedAt, completeBy, completedAt } = RECEIPT
  const status = { state, requestedAt, completeBy, completedAt }
  beforeEach(() => {
    // Only the date: whether the promised day has passed is what these cases are about.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(RECEIPT.requestedAt) })
  })
  afterEach(() => vi.useRealTimers())

  it.each([
    [
      {},
      [
        'In progress',
        'Requested on December 26, 2026',
        'Finishes by January 2, 2027',
        'The law can require us to keep an item for longer. Everything else is still deleted on time.',
      ],
    ],
    [
      { completeBy: '2026-12-26T11:00:00.000Z' },
      [
        'In progress',
        'Requested on December 26, 2026',
        'Overdue. This was due by December 26, 2026. We are still deleting your account.',
      ],
    ],
    [{ state: 'held' }, ['On hold.', 'Requested on December 26, 2026']],
    [
      { state: 'complete', completedAt: '2026-12-29T12:00:00.000Z' },
      ['Complete', 'Requested on December 26, 2026', 'Completed on December 29, 2026'],
    ],
  ])('[8.17-WEB-17] shows %o', async (over, lines) => {
    at(`#${RECEIPT.reference}`)
    calls.status.mockResolvedValue({ kind: 'found', status: { ...status, ...over } })
    const { container } = render(<AccountDeletionStatus />)
    await waitFor(() =>
      expect(
        [...screen.getByTestId('account-deletion-status').children].map((line) =>
          line.textContent.replace(/^On hold\..*/, 'On hold.')
        )
      ).toEqual(lines)
    )
    expect(calls.status.mock.calls[0]![1]).toBe(RECEIPT.reference)
    await expectAccessible(container)
  })

  it('[8.17-WEB-18] says a cut link matches nothing without asking the API', async () => {
    at('')
    render(<AccountDeletionStatus />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'does not match a deletion'
    )
    expect(calls.status).not.toHaveBeenCalled()
  })

  it('[8.17-WEB-19] reads again after a failure', async () => {
    at(`#${RECEIPT.reference}`)
    calls.status.mockResolvedValueOnce({ kind: 'unavailable' })
    calls.status.mockResolvedValueOnce({ kind: 'found', status })
    render(<AccountDeletionStatus />)
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('In progress')).toBeVisible()
  })
})
