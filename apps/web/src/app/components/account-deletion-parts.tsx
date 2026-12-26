'use client'
// Story 8.17 owner: the pieces the deletion screen, the public page and the status page share.
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { getAccountDeletionStrings, type AccountDeletionStrings } from '@couture/utils'
import { getI18n } from '../../i18n'

export function useAccountDeletionStrings(): {
  strings: AccountDeletionStrings
  language: string
} {
  const { i18n } = useTranslation('translation', { i18n: getI18n() })
  return {
    strings: getAccountDeletionStrings(i18n.language),
    language: i18n.language,
  }
}

const BUTTON_CLASS =
  'inline-flex min-h-12 items-center justify-center rounded-md px-4 py-3 text-center font-semibold hyphens-auto [overflow-wrap:anywhere] disabled:opacity-50'
export const PRIMARY_BUTTON_CLASS = `${BUTTON_CLASS} bg-primary text-on-primary`
export const DANGER_BUTTON_CLASS = `${BUTTON_CLASS} bg-danger text-on-danger`
export const SECONDARY_BUTTON_CLASS = `${BUTTON_CLASS} border border-line-strong text-ink`
export const TEXT_LINK_CLASS =
  'inline-flex min-h-11 items-center text-ink underline underline-offset-4 [overflow-wrap:anywhere]'

/** What goes, what stays and by when: the same words wherever deletion is offered. */
export function AccountDeletionFacts({ strings }: { strings: AccountDeletionStrings }) {
  return (
    <>
      <p className="text-base text-ink" data-testid="account-deletion-timing">
        {strings.timing} {strings.exception}
      </p>
      <FactList
        id="account-deletion-deleted"
        title={strings.deletedTitle}
        items={strings.deleted}
      />
      <FactList
        id="account-deletion-kept"
        title={strings.keptTitle}
        items={strings.kept}
      />
    </>
  )
}

function FactList({
  id,
  title,
  items,
}: {
  id: string
  title: string
  items: readonly string[]
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-lg font-semibold text-ink">
        {title}
      </h2>
      <ul className="list-disc space-y-1 pl-5 text-base text-ink-soft marker:text-ink-muted">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  )
}

export function DeletionAlert({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      data-testid="account-deletion-error"
      className="rounded-lg border border-danger-line bg-danger-surface px-4 py-3 text-sm text-danger-ink"
    >
      {children}
    </p>
  )
}
