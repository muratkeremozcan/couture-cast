// Learning path Step 99: Make weekly Plan easier to use.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-99-make-weekly-plan-easier-to-use
import { createHash, randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import {
  plannerReshuffleResponseSchema,
  plannerResponseSchema,
  type PlannerResponse,
} from '@couture/api-client/contracts/http'
import { createSavedLocation, createUser, createWardrobeItem } from '@couture/testing'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { isNonLocalEnvironment } from '../support/helpers/api-test'
import { commerceAccessToken, seedWebSession } from '../support/helpers/commerce-session'
import { expectInFold } from '../support/helpers/five-tab'
import {
  cleanupUserTestData,
  localPlaywrightDatabaseUrl,
} from '../support/helpers/user-test-data'

const route = '**/api/v1/commerce/premium/planner'
const comfortPreferences = {
  runsColdWarm: 'neutral',
  windTolerance: 'medium',
  precipPreparedness: 'medium',
} as const

test.use({
  authSessionEnabled: false,
  viewport: { width: 360, height: 640 },
  locale: 'en-US',
})

const wardrobes = [
  { name: 'one dress and separates', categories: ['dress', 'top', 'bottom'] },
  { name: 'multiple dresses', categories: ['dress', 'dress', 'shoes'] },
] as const

function morningLooks(week: PlannerResponse['data']) {
  expect(week.daysReady).toBe(7)
  return week.days.map((day) => {
    if (day.status !== 'ready') throw new Error(`Expected ready Plan on ${day.planDate}`)
    const morning = day.outfits.find(({ scenario }) => scenario === 'morning')
    if (!morning) throw new Error(`Expected Morning on ${day.planDate}`)
    return { day, morning }
  })
}

for (const { name, categories } of wardrobes) {
  test(`[P0] [STEP-99] the phone Plan varies Morning with ${name} and no forecast @local-lane`, async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    test.skip(
      isNonLocalEnvironment(testInfo),
      'Needs the isolated local API and database.'
    )
    const prisma = new PrismaClient({
      datasourceUrl: localPlaywrightDatabaseUrl().toString(),
    })
    const userId = randomUUID()

    try {
      await createUser(
        {
          id: userId,
          email: `plan-variety-${userId}@synthetic.test`,
          displayName: 'Synthetic Plan Member',
          birthdate: new Date('1990-06-15T00:00:00.000Z'),
          comfortPreferences,
        },
        { persist: true, prisma }
      )
      await prisma.complimentaryAccessGrant.create({
        data: { member_id: userId, reason: 'Synthetic Plan outfit variety' },
      })
      const locationKey = `plan-variety-${userId}`
      // Keep the server's 08:00 local window cutoff hours away from each reload.
      const utcHour = new Date().getUTCHours()
      const timezone = utcHour >= 4 && utcHour < 12 ? 'Pacific/Honolulu' : 'UTC'
      const location = await createSavedLocation(
        { userId, locationKey, label: 'Synthetic home', isPrimary: true, timezone },
        { persist: true, prisma }
      )
      const wardrobe = await Promise.all(
        categories.map((category) =>
          createWardrobeItem(
            {
              userId,
              category,
              comfortRange: 'mild',
              imageUrl: 'https://wardrobe.example.test/piece',
            },
            { persist: true, prisma }
          )
        )
      )
      expect(
        await prisma.weatherSnapshot.count({ where: { location_key: locationKey } })
      ).toBe(0)
      await seedWebSession(page, commerceAccessToken(userId))

      const openWeek = async (navigate: () => Promise<unknown>) => {
        const loaded = interceptNetworkCall({ method: 'GET', url: route })
        await navigate()
        await expect(
          page.getByRole('tab', { name: 'Plan', selected: true })
        ).toBeVisible()
        const response = await loaded
        expect(response.status).toBe(200)
        return morningLooks(plannerResponseSchema.parse(response.responseJson).data)
      }

      const week = await openWeek(() => page.goto('/looks?segment=plan'))
      const [dress, secondPiece, thirdPiece] = wardrobe
      if (!dress || !secondPiece || !thirdPiece)
        throw new Error('Expected all three fixture garments')
      const sampleShoes = name === 'one dress and separates'
      const completeOutfits = sampleShoes
        ? [
            [dress.id, 'default-shoes'],
            [secondPiece.id, thirdPiece.id, 'default-shoes'],
          ]
        : [
            [dress.id, thirdPiece.id],
            [secondPiece.id, thirdPiece.id],
          ]
      const firstDates = week.slice(0, 3)

      for (const [index, { day, morning }] of firstDates.entries()) {
        const card = page.getByTestId(`planner-day-${day.planDate}`)
        await expect(card.locator('[data-testid^="planner-outfit-"]')).toHaveCount(1)
        const rendered = card.getByTestId('planner-outfit-morning')
        await expect(rendered).toBeVisible()
        await expect(card.getByTestId('planner-weather-unavailable')).toHaveText(
          'Weather unavailable for this day'
        )
        const sampleLabel = card.getByTestId(`planner-starter-${day.planDate}`)
        if (sampleShoes) await expect(sampleLabel).toHaveText('Uses sample pieces')
        else await expect(sampleLabel).toHaveCount(0)

        expect(completeOutfits).toContainEqual(morning.garmentIds)
        const previous = firstDates[index - 1]
        if (previous) expect(morning.garmentIds).not.toEqual(previous.morning.garmentIds)
        const shownIds = morning.garmentIds.filter((id) => !id.startsWith('default-'))
        await expect(rendered.locator('[data-testid^="planner-garment-"]')).toHaveCount(
          shownIds.length
        )
        for (const id of shownIds)
          await expect(rendered.getByTestId(`planner-garment-${id}`)).toBeVisible()
      }

      const summarize = (looks: typeof week) =>
        looks.map(({ day, morning }) => ({
          date: day.planDate,
          version: day.version,
          garmentIds: morning.garmentIds,
        }))
      const firstDay = week[0]!.day.planDate
      await expectInFold(
        page,
        page.getByTestId(`planner-day-${firstDay}`).getByTestId('planner-outfit-morning'),
        'first generated Morning outfit'
      )
      await expectInFold(
        page,
        page.getByTestId(`planner-reshuffle-${firstDay}`),
        'first generated day action'
      )
      await testInfo.attach('synthetic-phone-plan-first-fold', {
        body: await page.screenshot(),
        contentType: 'image/png',
      })
      expect(summarize(await openWeek(() => page.reload()))).toEqual(summarize(week))
      await testInfo.attach('synthetic-plan-morning-outfits', {
        body: JSON.stringify(summarize(week)),
        contentType: 'application/json',
      })

      if (sampleShoes) {
        const generated = week.find(({ morning }) =>
          morning.garmentIds.includes(secondPiece.id)
        )!
        const chosen = week.find(({ day }) => day.planDate !== generated.day.planDate)!
        const persistedDate = (date: string) => new Date(`${date}T00:00:00.000Z`)
        const stored = (date: string) =>
          prisma.plannerDayPlan.findUniqueOrThrow({
            where: {
              user_id_location_id_plan_date: {
                user_id: userId,
                location_id: location.id,
                plan_date: persistedDate(date),
              },
            },
          })

        const reshuffled = interceptNetworkCall({
          method: 'POST',
          url: `${route}/${chosen.day.planDate}/reshuffle`,
        })
        await page.getByTestId(`planner-reshuffle-${chosen.day.planDate}`).click()
        const response = await reshuffled
        expect(response.status).toBe(200)
        const choice = plannerReshuffleResponseSchema.parse(response.responseJson).data
        const chosenMorning = choice.day.outfits.find(
          ({ scenario }) => scenario === 'morning'
        )!
        expect(choice.unchanged).toBe(false)
        expect(chosenMorning.garmentIds).not.toEqual(chosen.morning.garmentIds)
        const chosenRow = await stored(chosen.day.planDate)
        expect(chosenRow.source).toBe('reshuffled')
        expect(chosenRow.version).toBe(chosen.day.version + 1)

        const generatedRow = await stored(generated.day.planDate)
        expect(generatedRow.source).toBe('generated')
        // The exact pre-Step 99 hash and payload had no fallback policy revision.
        const legacyFingerprint = createHash('sha256')
          .update(
            JSON.stringify({
              locationId: location.id,
              weatherRevision: 'unavailable',
              comfortPreferences,
              locale: generatedRow.locale,
              garments: wardrobe
                .map((garment) => `${garment.id}:${garment.updated_at.toISOString()}`)
                .sort(),
              capsules: [],
              capsuleRevision: 0,
            })
          )
          .digest('hex')

        const legacy = await prisma.plannerDayPlan.update({
          where: { id: generatedRow.id },
          data: {
            dependency_fingerprint: legacyFingerprint,
            plan_payload: {
              isStarterWardrobe: true,
              weather: generated.day.weather,
              outfits: generated.day.outfits.map(({ scenario, comfortNotes }) => ({
                scenario,
                comfortNotes,
                garmentIds: [dress.id, 'default-shoes'],
                capsuleId: null,
                capsuleName: null,
                autoFilledGarmentIds: [],
                reasoningBadges: [],
              })),
            },
          },
        })

        const refreshedWeek = await openWeek(() => page.reload())
        const refreshed = refreshedWeek.find(
          ({ day }) => day.planDate === generated.day.planDate
        )!
        expect(
          refreshedWeek.find(({ day }) => day.planDate === chosen.day.planDate)?.morning
            .garmentIds
        ).toEqual(chosenMorning.garmentIds)
        expect(refreshed.morning.garmentIds).toEqual(generated.morning.garmentIds)
        const refreshedDay = page.getByTestId(`planner-day-${generated.day.planDate}`)
        await expect(
          refreshedDay.getByTestId(`planner-garment-${secondPiece.id}`)
        ).toBeVisible()
        const refreshedRow = await stored(generated.day.planDate)
        expect(refreshedRow.plan_payload).toMatchObject({ fallbackPolicyVersion: 1 })
        expect(refreshedRow.version).toBe(legacy.version + 1)
        expect(await stored(chosen.day.planDate)).toEqual(chosenRow)

        expect(summarize(await openWeek(() => page.reload()))).toEqual(
          summarize(refreshedWeek)
        )
        expect(await stored(generated.day.planDate)).toEqual(refreshedRow)
        expect(await stored(chosen.day.planDate)).toEqual(chosenRow)
      }
    } finally {
      await page.close()
      await prisma.$disconnect()
      await cleanupUserTestData(userId)
    }
  })
}
