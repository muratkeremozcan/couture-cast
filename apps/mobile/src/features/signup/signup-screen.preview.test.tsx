// Story 6.16 D8: signup from the guest preview keeps a way back. Story 8.1: the email code is
// verified first; the finish step owns the birthdate, the age refusal and the preview's fate.
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GUEST_PREVIEW_STRINGS } from '@couture/utils'

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  dismissTo: vi.fn(),
}))
vi.mock('expo-router', () => ({
  router: navigation,
  useLocalSearchParams: () => ({ from: 'preview' }),
}))
import SignupRoute from '../../../app/signup'
import { SignupScreen } from './signup-screen'

const detail = GUEST_PREVIEW_STRINGS['en-US'].conversionDetail

describe('mobile signup from the guest preview', () => {
  it('shows Back to preview next to the email code form', () => {
    render(<SignupScreen fromPreview />)
    expect(screen.getByTestId('signup-back-to-preview').textContent).toBe(
      detail.backToPreview
    )
    expect(screen.getByTestId('signup-email-input')).toBeTruthy()
    expect(screen.queryByLabelText('Birthdate')).toBeNull()
  })

  it('passes the exact literal from the route and navigates through the router', () => {
    const { unmount } = render(<SignupRoute />)
    fireEvent.click(screen.getByTestId('signup-back-to-preview'))
    expect(navigation.dismissTo).toHaveBeenCalledWith('/preview')
    unmount()
    render(<SignupScreen />)
    expect(screen.queryByTestId('signup-back-to-preview')).toBeNull()
  })
})
