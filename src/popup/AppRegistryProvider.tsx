import { RegistryContext } from '@effect/atom-react'
import type { ReactNode } from 'react'
import { appRegistry } from '@/popup/store'

/** Renders from the registry the store's actions write to. */
export function AppRegistryProvider({ children }: { children: ReactNode }) {
  return <RegistryContext.Provider value={appRegistry}>{children}</RegistryContext.Provider>
}
