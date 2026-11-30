'use client'

import { usePathname } from 'next/navigation'
import { createContext, useContext, useState, type ReactNode } from 'react'

const ProfileDisplayReturn = createContext(false)

export function ProfileDisplayFocusProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [visit, setVisit] = useState({ pathname, returnFromDisplay: false })

  // The settings layout survives transitions between its routes, including history traversals.
  if (visit.pathname !== pathname) {
    setVisit({
      pathname,
      returnFromDisplay:
        visit.pathname === '/settings/language' && pathname === '/settings',
    })
  }

  return (
    <ProfileDisplayReturn.Provider value={visit.returnFromDisplay}>
      {children}
    </ProfileDisplayReturn.Provider>
  )
}

export function useProfileDisplayReturn() {
  return useContext(ProfileDisplayReturn)
}
