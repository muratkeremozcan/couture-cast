// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
// Story CC-8.5 AC5: native paints the same `linear-gradient(135deg, ...)` web paints.
//
// `expo-linear-gradient` takes start and end points in unit space, and corner to corner
// (0,0 to 1,1) equals the CSS 135deg angle only on a square. CSS defines an angle gradient in
// pixel space: the gradient line runs through the center in the angle's direction with length
// L = w*|sin a| + h*|cos a|, isolines perpendicular to it. `gradientPointsForCssAngle` maps that
// line back to unit points for the measured card, so a wide settings card tilts its band exactly
// as the web card does.
import { describe, expect, it } from 'vitest'
import { gradientPointsForCssAngle } from './theme-card-surface'

type Point = { x: number; y: number }

function expectPoint(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 6)
  expect(actual.y).toBeCloseTo(expected.y, 6)
}

/** The CSS angle (0deg = to top, clockwise) and pixel length of the line between two unit points. */
function cssLine(start: Point, end: Point, width: number, height: number) {
  const dx = (end.x - start.x) * width
  const dy = (end.y - start.y) * height
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
  return { angle: (angle + 360) % 360, length: Math.hypot(dx, dy) }
}

describe('gradientPointsForCssAngle (CC-8.5 AC5)', () => {
  it('8.5-NAT-CARD-01 a square card is corner to corner', () => {
    const { start, end } = gradientPointsForCssAngle(135, 120, 120)
    expectPoint(start, { x: 0, y: 0 })
    expectPoint(end, { x: 1, y: 1 })
  })

  it('8.5-NAT-CARD-02 a wide card keeps the 135deg direction, so the points leave the unit square', () => {
    const { start, end } = gradientPointsForCssAngle(135, 300, 100)
    expectPoint(start, { x: 1 / 6, y: -0.5 })
    expectPoint(end, { x: 5 / 6, y: 1.5 })
  })

  it('8.5-NAT-CARD-03 a tall card mirrors the wide one', () => {
    const { start, end } = gradientPointsForCssAngle(135, 100, 300)
    expectPoint(start, { x: -0.5, y: 1 / 6 })
    expectPoint(end, { x: 1.5, y: 5 / 6 })
  })

  it.each([
    [135, 343, 96],
    [135, 358, 212],
    [135, 1, 500],
    [90, 343, 96],
    [180, 343, 96],
    [45, 200, 80],
  ])(
    '8.5-NAT-CARD-04 %sdeg on %sx%s reproduces the CSS angle and line length, centered',
    (angle, width, height) => {
      const { start, end } = gradientPointsForCssAngle(angle, width, height)
      const radians = (angle * Math.PI) / 180
      const line = cssLine(start, end, width, height)

      expect(line.angle).toBeCloseTo(angle, 6)
      expect(line.length).toBeCloseTo(
        Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians)),
        6
      )
      expectPoint(
        { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
        { x: 0.5, y: 0.5 }
      )
    }
  )

  it('8.5-NAT-CARD-05 axis angles land on the edge midpoints', () => {
    const right = gradientPointsForCssAngle(90, 343, 96)
    expectPoint(right.start, { x: 0, y: 0.5 })
    expectPoint(right.end, { x: 1, y: 0.5 })
    const down = gradientPointsForCssAngle(180, 343, 96)
    expectPoint(down.start, { x: 0.5, y: 0 })
    expectPoint(down.end, { x: 0.5, y: 1 })
  })

  it.each([
    [0, 0],
    [0, 96],
    [343, 0],
  ])(
    '8.5-NAT-CARD-06 an unmeasured %sx%s card falls back to corner to corner',
    (width, height) => {
      const { start, end } = gradientPointsForCssAngle(135, width, height)
      expect(start).toEqual({ x: 0, y: 0 })
      expect(end).toEqual({ x: 1, y: 1 })
    }
  )
})
