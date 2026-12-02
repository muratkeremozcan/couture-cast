// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC5: `ThemeCardSurface` paints a palette's `cardBg` stop list on native. Two or more
// stops render `expo-linear-gradient` with the measured card's CSS-angle points
// (`theme-card-surface.points.test.ts` proves the math); one stop renders a plain View.
//
// The one mocked seam is `LinearGradient`: it renders as a react-native View carrying its props as
// data attributes, so the test reads exactly what the native module would receive. Layout is real
// (react-native-web measures in the browser), so the points follow the card's actual size.
import React from 'react'
import { Text, type LayoutChangeEvent } from 'react-native'
import { render, screen, waitFor } from '@testing-library/react'
import { premiumPalettes } from '@couture/utils'
import { describe, expect, it, vi } from 'vitest'
import { ThemeCardSurface } from './theme-card-surface'

vi.mock('expo-linear-gradient', async () => {
  const { View } = await import('react-native')
  type Point = { x: number; y: number }
  return {
    LinearGradient: ({
      colors,
      start,
      end,
      ...rest
    }: React.ComponentProps<typeof View> & {
      colors: readonly string[]
      start?: Point
      end?: Point
    }) => (
      <View
        {...rest}
        // react-native-web renders `dataSet` as data-* attributes; React Native's types omit it.
        {...({
          dataSet: {
            gradient: 'linear',
            colors: JSON.stringify(colors),
            start: JSON.stringify(start ?? null),
            end: JSON.stringify(end ?? null),
          },
        } as object)}
      />
    ),
  }
})

const WINTER_STOPS = premiumPalettes.winter_metallic.light.cardBg

function parsed(element: HTMLElement, key: 'colors' | 'start' | 'end') {
  return JSON.parse(element.getAttribute(`data-${key}`) ?? 'null') as unknown
}

function expectPoint(value: unknown, expected: { x: number; y: number }) {
  const point = value as { x: number; y: number }
  expect(point.x).toBeCloseTo(expected.x, 4)
  expect(point.y).toBeCloseTo(expected.y, 4)
}

describe('ThemeCardSurface (CC-8.5 AC5)', () => {
  it('8.5-NAT-SURFACE-01 Winter Metallic light renders the two-stop gradient with the 135deg points of a wide card', async () => {
    render(
      <ThemeCardSurface
        stops={WINTER_STOPS}
        testID="surface"
        style={{ width: 300, height: 100 }}
      >
        <Text>Card body</Text>
      </ThemeCardSurface>
    )

    const surface = screen.getByTestId('surface')
    expect(surface.getAttribute('data-gradient')).toBe('linear')
    expect(parsed(surface, 'colors')).toEqual(['#F7FBFF', '#E9EDF6'])
    await waitFor(() => expectPoint(parsed(surface, 'start'), { x: 1 / 6, y: -0.5 }))
    expectPoint(parsed(surface, 'end'), { x: 5 / 6, y: 1.5 })
    expect(screen.getByText('Card body')).toBeInTheDocument()
  })

  it('8.5-NAT-SURFACE-02 a square card is corner to corner', async () => {
    render(
      <ThemeCardSurface
        stops={WINTER_STOPS}
        testID="surface"
        style={{ width: 120, height: 120 }}
      />
    )

    const surface = screen.getByTestId('surface')
    await waitFor(() => expectPoint(parsed(surface, 'start'), { x: 0, y: 0 }))
    expectPoint(parsed(surface, 'end'), { x: 1, y: 1 })
  })

  it('8.5-NAT-SURFACE-03 an unmeasured card falls back to corner to corner', () => {
    render(
      <ThemeCardSurface
        stops={WINTER_STOPS}
        testID="surface"
        style={{ width: 0, height: 0 }}
      />
    )

    const surface = screen.getByTestId('surface')
    expect(parsed(surface, 'start')).toEqual({ x: 0, y: 0 })
    expect(parsed(surface, 'end')).toEqual({ x: 1, y: 1 })
  })

  it('8.5-NAT-SURFACE-04 angleDeg changes the direction (90deg runs left to right)', async () => {
    render(
      <ThemeCardSurface
        stops={WINTER_STOPS}
        angleDeg={90}
        testID="surface"
        style={{ width: 300, height: 100 }}
      />
    )

    const surface = screen.getByTestId('surface')
    await waitFor(() => expectPoint(parsed(surface, 'start'), { x: 0, y: 0.5 }))
    expectPoint(parsed(surface, 'end'), { x: 1, y: 0.5 })
  })

  it('8.5-NAT-SURFACE-05 one stop renders a plain View in that color, never a gradient', () => {
    render(
      <ThemeCardSurface
        stops={premiumPalettes.jewel_radiance.light.cardBg}
        testID="surface"
        style={{ width: 300, height: 100, borderRadius: 12 }}
      >
        <Text>Solid body</Text>
      </ThemeCardSurface>
    )

    const surface = screen.getByTestId('surface')
    expect(surface.getAttribute('data-gradient')).toBeNull()
    expect(getComputedStyle(surface).backgroundColor).toBe('rgb(244, 246, 251)')
    expect(getComputedStyle(surface).borderTopLeftRadius).toBe('12px')
    expect(screen.getByText('Solid body')).toBeInTheDocument()
  })

  it('8.5-NAT-SURFACE-06 Winter Metallic dark is one stop, so it renders solid', () => {
    render(
      <ThemeCardSurface
        stops={premiumPalettes.winter_metallic.dark.cardBg}
        testID="surface"
        style={{ width: 300, height: 100 }}
      />
    )

    const surface = screen.getByTestId('surface')
    expect(surface.getAttribute('data-gradient')).toBeNull()
    expect(getComputedStyle(surface).backgroundColor).toBe('rgb(30, 34, 42)')
  })

  it('8.5-NAT-SURFACE-07 the caller style wins over the stop color it is merged after', () => {
    render(
      <ThemeCardSurface
        stops={['#F4F6FB']}
        testID="surface"
        style={{ width: 300, height: 100, backgroundColor: '#000000' }}
      />
    )

    expect(getComputedStyle(screen.getByTestId('surface')).backgroundColor).toBe(
      'rgb(0, 0, 0)'
    )
  })

  it("8.5-NAT-SURFACE-08 the caller's onLayout still receives the measurement on both paths", async () => {
    const gradientLayout = vi.fn<(event: LayoutChangeEvent) => void>()
    const solidLayout = vi.fn<(event: LayoutChangeEvent) => void>()

    render(
      <>
        <ThemeCardSurface
          stops={WINTER_STOPS}
          onLayout={gradientLayout}
          style={{ width: 300, height: 100 }}
        />
        <ThemeCardSurface
          stops={['#F4F6FB']}
          onLayout={solidLayout}
          style={{ width: 200, height: 50 }}
        />
      </>
    )

    await waitFor(() => expect(gradientLayout).toHaveBeenCalled())
    await waitFor(() => expect(solidLayout).toHaveBeenCalled())
    expect(gradientLayout.mock.calls[0]![0].nativeEvent.layout).toMatchObject({
      width: 300,
      height: 100,
    })
    expect(solidLayout.mock.calls[0]![0].nativeEvent.layout).toMatchObject({
      width: 200,
      height: 50,
    })
  })
})
