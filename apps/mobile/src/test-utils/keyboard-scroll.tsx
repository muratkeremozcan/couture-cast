// The Android keyboard covered buttons on several forms, and those forms did not scroll. The shared
// `KeyboardScroll` keeps a form reachable, and its own tests hold what it does. A screen's test only
// has to show that the field and the button are inside it:
//
//   vi.mock('@/components/keyboard-scroll', async (original) =>
//     (await import('@/src/test-utils/keyboard-scroll.js')).marked(await original())
//   )
import type { ComponentProps } from 'react'
import { screen } from '@testing-library/react'
import { expect } from 'vitest'
import type * as KeyboardScrollModule from '@/components/keyboard-scroll'

type Module = typeof KeyboardScrollModule

/** The real component inside an element the test can find. The element takes no space. */
export const marked = ({ KeyboardScroll }: Module): Module => ({
  KeyboardScroll: (props: ComponentProps<Module['KeyboardScroll']>) => (
    <div data-testid="keyboard-scroll" style={{ display: 'contents' }}>
      <KeyboardScroll {...props} />
    </div>
  ),
})

export function expectReachableWithKeyboard(...controls: HTMLElement[]) {
  const form = screen.getByTestId('keyboard-scroll')
  for (const control of controls) expect(form).toContainElement(control)
}
