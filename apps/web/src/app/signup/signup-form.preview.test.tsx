// Learning path Step 56: Guest wardrobe and outfit preview.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-56-guest-wardrobe-and-outfit-preview
// Story 6.16 D8: signup from the guest preview keeps a way back. Story 8.1: the email code is
// verified first; the finish step owns the birthdate, the age refusal and the preview's fate.
// Learning path Step 68: Five-tab navigation and back pattern.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-68-five-tab-navigation-and-back-pattern
// Story CC-7.11 test owner (TEA): the top bar's history-aware back reads the router (D11).
// Test design: _bmad-output/test-artifacts/test-design-7-11-five-tab-navigation-back-pattern.md
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type * as NextNavigation from 'next/navigation'
import { GUEST_PREVIEW_STRINGS } from '@couture/utils'
import SignupPage from './page'
import { SignupForm } from './signup-form'

// Story CC-7.11 D11: the top bar's back reads the router. Outside a mounted app router the real
// hook throws, so the test supplies one and keeps the rest of next/navigation.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof NextNavigation>()),
  useRouter: () => ({
    back: vi.fn(),
    replace: vi.fn(),
    push: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}))

const detail = GUEST_PREVIEW_STRINGS['en-US'].conversionDetail

describe('signup from the guest preview', () => {
  it('shows Back to preview next to the email code form', () => {
    render(<SignupForm fromPreview />)
    const back = screen.getByTestId('signup-back-to-preview')
    expect(back.getAttribute('href')).toBe('/preview')
    expect(back.textContent).toBe(detail.backToPreview)
    expect(screen.getByTestId('signup-email-code-form')).toBeInTheDocument()
    expect(screen.queryByLabelText('Birthdate')).toBeNull()
  })

  it('shows no preview links without from=preview', async () => {
    render(await SignupPage({ searchParams: Promise.resolve({ from: 'Preview' }) }))
    expect(screen.queryByTestId('signup-back-to-preview')).toBeNull()
  })

  it('passes the exact literal through the page', async () => {
    render(await SignupPage({ searchParams: Promise.resolve({ from: 'preview' }) }))
    expect(screen.getByTestId('signup-back-to-preview')).toBeInTheDocument()
  })
})
