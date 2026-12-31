// Learning path Step 141: Capsule and closet styling specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-141-capsule-and-closet-styling-specs
import { openCapsules } from '../../screens/capsules'
import { scrollAboveKeyboard, scrollDownTo } from '../../support/actions/scroll'
import { fieldText, fillFocused } from '../../support/actions/text'
import { expect, log, test } from '../../support/merged-fixtures'

const name = 'Weekend layers'

test(
  'a member creates, reorders, reopens and deletes a capsule',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-capsule-create-flow.yaml' },
      { type: 'evidence', description: 'saved-capsule-order' },
    ],
  },
  async ({
    screen,
    phone,
    device,
    platform,
    member,
    backend,
    own,
    recurse,
    signIn,
    saveScreenshot,
  }) => {
    const id = (value: string) => screen.getByTestId(value)
    const { top, outerwear } = member.garments
    const readCreated = () =>
      backend.withPrisma((prisma) =>
        prisma.outfitCapsule.findMany({
          where: { user_id: member.userId, id: { not: member.capsuleId } },
          select: {
            id: true,
            name: true,
            garment_joins: {
              orderBy: { garment_order: 'asc' },
              select: { garment_id: true, garment_order: true },
            },
          },
        })
      )
    const orderRow = (garment: string, position: number) =>
      id(`reorder-row-${garment}`).getByText(new RegExp(`^${position}\\. `))

    await signIn()
    await openCapsules(screen)
    await expect(screen.getByText(name, { exact: true })).toHaveCount(0)

    await log.step('Name the capsule and select two garments in order')
    await id('create-capsule-button').tap()
    const builder = id('mobile-capsule-builder-container')
    const input = id('capsule-name-input')
    const showInBuilder = (target: ReturnType<typeof id>) =>
      scrollAboveKeyboard(
        { screen, recurse, platform: platform!, phone },
        id('edge-to-edge-modal-keyboard-view'),
        target,
        input
      )
    await expect(builder).toBeVisible()
    await expect(input).toBeVisible()
    // The sheet rises with the keyboard, and fill() taps the field again. Open the keyboard first,
    // so that tap lands on a field at rest.
    await input.tap()
    await showInBuilder(input)
    await fillFocused(input, name)
    await recurse(
      () => fieldText(input, platform!),
      (value) => value === name,
      {
        error: 'The capsule name did not match the entered text',
      }
    )
    for (const garment of [top, outerwear]) {
      const choice = id(`garment-checkbox-${garment}`)
      await showInBuilder(choice)
      await expect(choice).not.toBeChecked()
      await choice.tap()
      await expect(choice).toBeChecked()
    }

    if (platform === 'android') {
      expect(
        await phone.keyboardTop(),
        'The keyboard stays open during selection'
      ).toBeDefined()
      await screen.goBack()
      // recurse reads an undefined result as no result, so poll a boolean.
      await recurse(
        async () => (await phone.keyboardTop()) === undefined,
        (gone) => gone,
        { error: 'Android Back did not dismiss the keyboard' }
      )
      await expect(builder).toBeVisible()
    }

    await log.step('Move the top after the outerwear and save')
    const moveDown = id(`move-down-button-${top}`)
    await scrollDownTo(device, recurse, moveDown)
    await expect(orderRow(top, 1)).toBeVisible()
    await expect(moveDown).toBeEnabled()
    await moveDown.tap()
    await scrollDownTo(device, recurse, id(`reorder-row-${top}`))
    await expect(orderRow(top, 2)).toBeVisible()
    await id('save-capsule-button').tap()

    await log.step(
      'Read the saved name and order from the database and reopen the capsule'
    )
    await expect(builder).not.toBeVisible()
    const created = await recurse(readCreated, (rows) => rows.length > 0, {
      error: 'The app did not save a new capsule',
    })
    for (const row of created) own({ kind: 'capsule', id: row.id })
    expect(created).toHaveLength(1)
    const [capsule] = created
    const card = id(`capsule-card-${capsule!.id}`)
    await card.scrollIntoViewIfNeeded()
    await expect(card.getByText(name, { exact: true })).toBeVisible()
    await expect(card.getByText('2 garments · Ready', { exact: true })).toBeVisible()

    const edit = id(`edit-capsule-button-${capsule!.id}`)
    await edit.scrollIntoViewIfNeeded()
    await edit.tap()
    await expect(input).toBeVisible()
    await recurse(
      () => fieldText(input, platform!),
      (value) => value === name,
      {
        error: 'The reopened capsule name did not match',
      }
    )
    const count = screen.getByText('Garments (2 of 10 selected)', { exact: true })
    await count.scrollIntoViewIfNeeded()
    await expect(count).toBeVisible()
    await id(`reorder-row-${outerwear}`).scrollIntoViewIfNeeded()
    await expect(orderRow(outerwear, 1)).toBeVisible()
    await id(`reorder-row-${top}`).scrollIntoViewIfNeeded()
    await expect(orderRow(top, 2)).toBeVisible()
    expect(capsule, 'The stored capsule has the reopened order').toMatchObject({
      name,
      garment_joins: [
        { garment_id: outerwear, garment_order: 0 },
        { garment_id: top, garment_order: 1 },
      ],
    })
    saveScreenshot('saved-capsule-order', await screen.screenshot({ format: 'png' }))

    await log.step('Delete the exact capsule and verify it is gone')
    await id('close-modal-button').tap()
    await expect(builder).not.toBeVisible()
    const remove = id(`delete-capsule-button-${capsule!.id}`)
    await remove.scrollIntoViewIfNeeded()
    await expect(card).toBeVisible()
    const [dialog] = await Promise.all([screen.waitForEvent('dialog'), remove.tap()])
    expect(dialog.type()).toBe('confirm')
    await expect(screen.getByText('Delete this capsule?', { exact: true })).toBeVisible()
    await dialog.tap('Delete capsule')
    await expect(card).not.toBeVisible()
    await recurse(readCreated, (rows) => rows.length === 0, {
      error: 'The deleted capsule was still in the database',
    })
    await expect(id(`capsule-card-${member.capsuleId}`)).toBeVisible()
  }
)
