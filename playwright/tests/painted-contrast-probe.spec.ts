// Story CC-7.9 test owner (TEA): self-checks of the painted-contrast probe on inline pages, so a
// probe rule is proven on the shape that broke it before it runs on product screens. Each skip
// branch is exercised alone, next to visible low-contrast text that must still fail (Codex
// check 3), and the focus ring rule has negative controls.
// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  focusRing,
  paintedPixelsAt,
  textContrastFailures,
} from '../support/helpers/painted-contrast'

const PAGE = (body: string, css = '') => `<!doctype html>
<html><head><style>
  body { margin: 0; font: 16px/1.4 sans-serif; background: #ffffff; color: #111111; }
  section { position: relative; padding: 24px; }
  .faint { color: #c8c8c8; }
  ${css}
</style></head><body>${body}</body></html>`

const VISIBLE = '<span>City Spotlight</span><p class="faint">Faint visible line.</p>'
const root = (page: Page) => page.getByTestId('probe-root')
const failingTexts = async (page: Page) =>
  (await textContrastFailures(root(page))).map((failure) => failure.text)

/**
 * Removes `timed-faint` from the element once its first reading is done (at its first mask
 * shot): a faint state that ends while the failure's evidence is being measured.
 */
const clearAfterFirstReading = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const element = document.querySelector(target)!
    const observer = new MutationObserver(() => {
      if (!element.hasAttribute('data-tea-ink')) return
      if (getComputedStyle(element).webkitTextFillColor !== 'rgb(255, 0, 255)') return
      element.classList.remove('timed-faint')
      observer.disconnect()
    })
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    })
  }, selector)

test.describe('painted-contrast probe @local-lane', () => {
  test.use({ authSessionEnabled: false })

  // CI e5d4cfa5: the community live region (an sr-only div) holds a span that keeps its own
  // 428 x 19 box over the visible eyebrow; the scan measured it and refused it as covered.
  for (const [id, label, hidden] of [
    [
      '7.9-PROBE-001a',
      'clip rect(0 0 0 0) on an absolutely positioned parent',
      '<div style="position:absolute;width:10px;height:10px;overflow:visible;clip:rect(0,0,0,0);white-space:nowrap"><span>Hidden by clip on a positioned box.</span></div>',
    ],
    [
      '7.9-PROBE-001b',
      'clip-path inset(50%) on the parent',
      '<div style="position:absolute;clip-path:inset(50%);white-space:nowrap"><span>Hidden by clip-path inset.</span></div>',
    ],
    [
      '7.9-PROBE-001c',
      'a 1 x 1 px parent that clips both axes',
      '<div style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap"><span>Hidden in a one pixel box.</span></div>',
    ],
  ] as const) {
    test(`[P1] [${id}] text hidden by ${label} is skipped; the faint visible line still fails`, async ({
      page,
    }) => {
      await page.setContent(
        PAGE(`<section data-testid="probe-root">${hidden}${VISIBLE}</section>`)
      )
      expect(await failingTexts(page)).toEqual(['Faint visible line.'])
    })
  }

  test('[P1] [7.9-PROBE-001d] clip on a box that is not positioned clips nothing, so its faint text is measured', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root"><div style="clip:rect(0,0,0,0)"><span class="faint">Clip ignored here.</span></div><span>City Spotlight</span></section>'
      )
    )
    expect(await failingTexts(page)).toEqual(['Clip ignored here.'])
  })

  // Codex check 4: a positioned child escapes the overflow of a wrapper below its containing
  // block, so a 1 px wrapper hides nothing of it.
  test('[P1] [7.9-PROBE-001f] an absolutely positioned child escapes a 1 px wrapper below its containing block and is measured', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root" style="height:120px"><div style="width:1px;height:1px;overflow:hidden"><span class="faint" style="position:absolute;left:24px;top:60px;white-space:nowrap">Escapes the wrapper.</span></div><span>City Spotlight</span></section>'
      )
    )
    expect(await failingTexts(page)).toEqual(['Escapes the wrapper.'])
  })

  // Codex check 4: one run over two backgrounds 1% apart, one failing by a hair; the failing one
  // decides at both floors.
  for (const [id, label, size, left, right, floor] of [
    ['7.9-PROBE-010a', 'normal text at 4.5:1', '16px', '#747474', '#757474', 4.5],
    ['7.9-PROBE-010b', 'large text at 3:1', '24px', '#595959', '#59595a', 3],
  ] as const) {
    test(`[P1] [${id}] ${label}: a background just under the floor fails beside one just over it`, async ({
      page,
    }) => {
      await page.setContent(
        PAGE(
          `<section data-testid="probe-root"><p style="font-size:${size};font-weight:700;color:#000000;background:linear-gradient(90deg, ${left} 50%, ${right} 50%);padding:8px 0;margin:0">HHHHHHHHHHHH MMMMMMMMMMMM</p></section>`
        )
      )
      const failures = await textContrastFailures(root(page))
      expect(failures.map((failure) => failure.text)).toEqual([
        'HHHHHHHHHHHH MMMMMMMMMMMM',
      ])
      expect(failures[0]!.required).toBe(floor)
      expect(failures[0]!.ratio).toBeLessThan(floor)
    })
  }

  test('[P1] [7.9-PROBE-002] text painted over by an opaque layer is still refused as covered', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root"><span>City Spotlight</span><div class="cover"></div></section>',
        '.cover { position: absolute; inset: 24px 0 auto 0; height: 40px; background: #ffffff; }'
      )
    )
    await expect(textContrastFailures(root(page))).rejects.toThrow(/covered by div/)
  })

  const BUTTON_CSS = `
    button { margin: 40px; width: 96px; height: 40px; border: 1px solid #111111;
      border-radius: 8px; background: #ffffff; color: #111111; font: 16px sans-serif; }
    button:focus { outline: none; }`
  const ring = async (page: Page, css: string, extra = '') => {
    await page.setContent(
      PAGE(`<button type="button">Applaud</button>${extra}`, BUTTON_CSS + css)
    )
    const button = page.getByRole('button', { name: 'Applaud' })
    // A keyboard Tab first, so a later programmatic focus matches :focus-visible.
    await page.keyboard.press('Tab')
    return focusRing(button, async () => {
      await button.focus()
      await expect(button).toBeFocused()
    })
  }

  test('[P1] [7.9-PROBE-003] a 2 px outline at offset 2 covers the WCAG 2.4.13 area at 3:1', async ({
    page,
  }) => {
    const result = await ring(
      page,
      'button:focus-visible { outline: 2px solid #111111; outline-offset: 2px; }'
    )
    expect(result!.qualifying).toBeGreaterThanOrEqual(result!.required!)
  })

  test('[P1] [7.9-PROBE-004] focus that paints no ring falls short of the area', async ({
    page,
  }) => {
    const result = await ring(page, '')
    expect(result!.qualifying).toBeLessThan(result!.required!)
  })

  test('[P1] [7.9-PROBE-005] focus that moves the control is refused before scoring', async ({
    page,
  }) => {
    await expect(
      ring(page, 'button:focus-visible { transform: translateX(6px); }')
    ).rejects.toThrow(/moved between the shots/)
  })

  test('[P1] [7.9-PROBE-006] a faint ring that changes pixels below 3:1 falls short of the area', async ({
    page,
  }) => {
    const result = await ring(
      page,
      'button:focus-visible { outline: 2px solid #e6e6e6; outline-offset: 2px; }'
    )
    expect(result!.painted).toBeGreaterThan(0)
    expect(result!.qualifying).toBeLessThan(result!.required!)
  })

  // CI 48c7a01e: a white band over the top half of the applause pill left the ring only on the
  // bottom half; it read as a short ring, not as the cover it is.
  test('[P1] [7.9-PROBE-007] a layer over the top half of the control is refused as a cover', async ({
    page,
  }) => {
    await expect(
      ring(
        page,
        `button:focus-visible { outline: 2px solid #111111; outline-offset: 2px; }
        .band { position: absolute; left: 0; right: 0; top: 30px; height: 26px; background: #ffffff; }`,
        '<div class="band"></div>'
      )
    ).rejects.toThrow(/covered by div/)
  })

  // Codex check 4: a strip inside the clip margin that repaints when the button takes focus
  // changes 640 samples at 21:1, more than the button's 517, while the button shows no ring.
  test('[P1] [7.9-PROBE-008] paint elsewhere that changes on focus is not the control ring', async ({
    page,
  }) => {
    const result = await ring(
      page,
      `.strip { position: absolute; left: 48px; top: 32px; width: 80px; height: 8px; background: #ffffff; }
      body:has(button:focus-visible) .strip { background: #000000; }`,
      '<div class="strip"></div>'
    )
    expect(result!.qualifying).toBeLessThan(result!.required!)
  })

  // Codex check 4: a blur that moves the control leaves the exclusion where the bare shot sees
  // it; focus repainting the control's own fill is no ring either.
  test('[P1] [7.9-PROBE-009] a control moved on blur that only repaints its own fill falls short', async ({
    page,
  }) => {
    const result = await ring(
      page,
      `button.moved { transform: translateX(9px); }
      button:focus-visible { background: #000000; color: #ffffff; }`,
      "<script>document.querySelector('button').addEventListener('blur', (event) => event.target.classList.add('moved'))</script>"
    )
    expect(result!.qualifying).toBeLessThan(result!.required!)
  })

  // Story CC-8.5 review follow-up: only a glyph the markup marks decorative leaves the text scan,
  // and only while its own text is nothing but pictographs.
  test('[P1] [8.5-PROBE-001] unmarked symbol and punctuation labels are still measured', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root"><span class="faint">\u203C</span> <span class="faint">\u2139\uFE0E</span> <span class="faint">\u00A9</span></section>'
      )
    )
    expect((await failingTexts(page)).sort()).toEqual(
      ['\u00A9', '\u203C', '\u2139\uFE0E'].sort()
    )
  })

  test('[P1] [8.5-PROBE-002] a faint count beside a marked emoji still fails', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root"><span class="faint"><span data-decorative-glyph="">\u{1F44F}</span> 7</span></section>'
      )
    )
    expect(await failingTexts(page)).toEqual(['7'])
  })

  test('[P1] [8.5-PROBE-003] the marker never exempts text: a marked faint label with a number still fails', async ({
    page,
  }) => {
    // Letters, numbers and punctuation keep a marked element a text target. (A marked emoji with
    // a count beside it in one text node is measured too, but its own dark outline can carry the
    // rating, so the proof uses text alone.)
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root"><span class="faint" data-decorative-glyph="">7 likes</span></section>'
      )
    )
    expect(await failingTexts(page)).toEqual(['7 likes'])
  })

  test('[P1] [8.5-PROBE-004] a marked emoji alone is skipped; the faint visible line still fails', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        `<section data-testid="probe-root"><span class="faint" data-decorative-glyph="">\u{1F44F}</span>${VISIBLE}</section>`
      )
    )
    expect(await failingTexts(page)).toEqual(['Faint visible line.'])
  })

  // CI 62266827: "0 reactions" read 3.959 on a Winter Metallic light card where its ink reads 5.19.
  // On Linux CI the first repaint of a text run after it is marked paints its glyphs lighter, and
  // over a dithered gradient that pair rated the run low; an immediate second pair read true.
  // Each run's ink is now toggled once before its shots. The card below is that shape: on Linux,
  // its black 12 px button label read 3.09 without the warm-up. Its layout is load-bearing: the
  // effect depends on where the text sits over the gradient.
  test('[P1] [8.5-PROBE-006] a first repaint over a gradient does not decide the ratio: readable text passes, faint text still fails', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root" style="padding:16px"><div style="border-radius:8px;padding:8px;background-color:#E9EDF6;background-image:linear-gradient(135deg,#F7FBFF,#E9EDF6)"><button style="min-height:44px;border-radius:9999px;border:1px solid #ccc;padding:0 12px;font-size:12px;background:transparent">x 0</button><p style="font:400 12px sans-serif;color:#5c5c66;margin:8px 0 0">0 reactions</p></div><p class="faint">Faint visible line.</p><p class="ghost">Barely there.</p></section>',
        '.ghost { color: #f0f0f0; }'
      )
    )
    const failures = await textContrastFailures(root(page))
    expect(failures.map((failure) => failure.text)).toEqual([
      'Faint visible line.',
      'Barely there.',
    ])
    // Both are measured as painted ink, the lightest included (#f0f0f0 is 45 from white).
    for (const failure of failures) {
      expect(failure.painted).toBeGreaterThan(0)
      expect(failure.ratio).toBeGreaterThan(1)
      expect(failure.ratio).toBeLessThan(4.5)
    }
  })

  test('[P1] [8.5-PROBE-007] steady faint text under a resting pointer still fails', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        `<section data-testid="probe-root"><p class="hover-faint">Faint while hovered.</p>${VISIBLE}</section>`,
        '.hover-faint:hover { color: #c8c8c8; }'
      )
    )
    const hovered = page.getByText('Faint while hovered.')
    await hovered.hover()
    await expect(hovered).toHaveCSS('color', 'rgb(200, 200, 200)')
    expect(await failingTexts(page)).toEqual([
      'Faint while hovered.',
      'Faint visible line.',
    ])
  })

  // The failure's evidence is measured once more; parking the pointer for it closed the popover,
  // the scan restarted on the changed list, and the failure was lost.
  test('[P1] [8.5-PROBE-008] faint text in a hover-opened popover fails, and the popover stays open', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root"><div class="trigger">Options<div class="pop"><p class="faint">Faint popover item.</p></div></div></section>',
        '.pop { display: none; } .trigger:hover .pop { display: block; }'
      )
    )
    await page.getByText('Options').hover()
    const item = page.getByText('Faint popover item.')
    await expect(item).toBeVisible()
    expect(await failingTexts(page)).toEqual(['Faint popover item.'])
    await expect(item).toBeVisible()
  })

  test('[P1] [8.5-PROBE-009] a faint reading stands even when the faint state ends right after it', async ({
    page,
  }) => {
    await page.setContent(
      PAGE(
        '<section data-testid="probe-root"><p class="timed-faint">Faint for a moment.</p></section>',
        '.timed-faint { color: #c8c8c8; }'
      )
    )
    await clearAfterFirstReading(page, '.timed-faint')
    expect(await failingTexts(page)).toEqual(['Faint for a moment.'])
  })

  test('[P1] [8.5-PROBE-005] two painted samples tell a 135deg gradient from a gradient that paints nothing', async ({
    page,
  }) => {
    const card = (size: string) =>
      `<div data-testid="${size}" style="width:300px;height:120px;background-color:#E9EDF6;background-image:linear-gradient(135deg,#F7FBFF,#E9EDF6);${size === 'empty' ? 'background-size:0 0;background-repeat:no-repeat;' : ''}"></div>`
    await page.setContent(PAGE(`${card('painted')}${card('empty')}`))
    const lighterBy = async (testId: string) => {
      const [upper, lower] = await paintedPixelsAt(page.getByTestId(testId), [
        [10, 10],
        [290, 106],
      ])
      return (
        upper!.reduce((sum, value) => sum + value, 0) -
        lower!.reduce((sum, value) => sum + value, 0)
      )
    }
    // The painted gradient is lighter on the Glacier side; the empty one paints solid Ice
    // everywhere while its computed background-image is the same gradient.
    expect(await lighterBy('painted')).toBeGreaterThanOrEqual(20)
    expect(await lighterBy('empty')).toBe(0)
    expect(
      await page
        .getByTestId('empty')
        .evaluate((el) => getComputedStyle(el).backgroundImage)
    ).toContain('linear-gradient(135deg')
  })
})
