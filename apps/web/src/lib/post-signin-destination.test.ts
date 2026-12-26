// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { beforeEach, describe, expect, it } from 'vitest'
import { clearAccountStorage, clearTabStorage } from './browser-persistence'
import {
  clearSignInIntent,
  destinationAfterSignIn,
  rememberSignInIntent,
} from './post-signin-destination'

const open = (query: string) => rememberSignInIntent(new URLSearchParams(query))

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
})

describe('sign-in from the public deletion page (Story 8.17 AC15)', () => {
  it('[8.17-WEB-21] returns to the deletion screen once', async () => {
    open('next=account-deletion')
    await expect(destinationAfterSignIn(false)).resolves.toBe('/settings/account/delete')
    await expect(destinationAfterSignIn(false)).resolves.toBe('/')
  })

  it('[8.17-WEB-22] survives a Google attempt that came back without signing in', async () => {
    open('next=account-deletion')
    open('google=cancelled')
    await expect(destinationAfterSignIn(false)).resolves.toBe('/settings/account/delete')
  })

  it.each(['', 'next=https://evil.test', 'next=/wardrobe', 'from=preview'])(
    '[8.17-WEB-23] sign-in opened as "%s" goes Home and drops an older intent',
    async (query) => {
      open('next=account-deletion')
      open(query)
      await expect(destinationAfterSignIn(false)).resolves.toBe('/')
    }
  )

  it('[8.17-WEB-24] a new account starts on Home', async () => {
    open('next=account-deletion')
    clearSignInIntent()
    await expect(destinationAfterSignIn(false)).resolves.toBe('/')
  })
})

describe('clearAccountStorage (Story 8.17 AC14)', () => {
  it('[8.17-WEB-25] removes account data and keeps device settings and other apps', () => {
    window.localStorage.setItem('couturecast.member-sample-bookmarks.member-a', '[1]')
    window.localStorage.setItem('couturecast.planner-time-slots.v2.member-a', '["am"]')
    window.localStorage.setItem('couturecast.display-preferences', '{}')
    window.localStorage.setItem('other', 'kept')
    window.sessionStorage.setItem('couturecast.style-piece.member-a', 'piece')
    clearAccountStorage('member-a')
    clearTabStorage()
    expect(Object.keys(window.localStorage).sort()).toEqual([
      'couturecast.display-preferences',
      'other',
    ])
    expect(window.sessionStorage).toHaveLength(0)
  })
})
