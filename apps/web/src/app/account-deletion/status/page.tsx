import type { Metadata } from 'next'
import { AccountDeletionStatus } from './account-deletion-status'

export const metadata: Metadata = {
  title: 'Account deletion status',
  robots: { index: false, follow: false },
}

export default function AccountDeletionStatusPage() {
  return <AccountDeletionStatus />
}
