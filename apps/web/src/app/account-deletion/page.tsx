import type { Metadata } from 'next'
import { PublicAccountDeletion } from './public-account-deletion'

export const metadata: Metadata = {
  title: 'Delete your CoutureCast account',
  description:
    'How to delete your CoutureCast account and data on the web, what is deleted and what is kept.',
}

export default function AccountDeletionPage() {
  return <PublicAccountDeletion />
}
