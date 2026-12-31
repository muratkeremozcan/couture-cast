import { openCapsules } from '../../screens/capsules'
import { scrollDownTo } from '../../support/actions/scroll'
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
    const input = id('capsule-name-input')
    await expect(input).toBeVisible()
    await fillFocused(input, name)
    await recurse(
      () => fieldText(input, platform!),
      (value) => value === name,
      {
        error: 'The capsule name did not match the entered text',
      }
    )
    await screen.keyboard.hide()
    for (const garment of [top, outerwear]) {
      const choice = id(`garment-checkbox-${garment}`)
      await choice.scrollIntoViewIfNeeded()
      await expect(choice).not.toBeChecked()
      await choice.tap()
      await expect(choice).toBeChecked()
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
    await expect(input).not.toBeVisible()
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
    expect(await fieldText(input, platform!)).toBe(name)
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
    const remove = id(`delete-capsule-button-${capsule!.id}`)
    await remove.scrollIntoViewIfNeeded()
    await expect(card).toBeVisible()
    await remove.tap()
    await expect(screen.getByText('Delete this capsule?', { exact: true })).toBeVisible()
    // Android displays the system alert action in capitals.
    const confirm = screen.getByText(/^delete capsule$/i)
    await expect(confirm).toHaveCount(1)
    await confirm.tap()
    await expect(card).not.toBeVisible()
    await recurse(readCreated, (rows) => rows.length === 0, {
      error: 'The deleted capsule was still in the database',
    })
    await expect(id(`capsule-card-${member.capsuleId}`)).toBeVisible()
  }
)
