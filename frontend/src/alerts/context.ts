import { createContext, useContext } from 'react'

// An alert is one of:
//   new_version          someone registered a version of one of your datasets
//   original_revoked     the original (v1) that one of your versions is based on was revoked
//   original_reinstated  ...and then brought back
export type AlertKind = 'new_version' | 'original_revoked' | 'original_reinstated'

export interface AlertItem {
  id: number
  kind: AlertKind
  created_at: string
  is_read: boolean
  in_sidebar: boolean // false = removed from the side panel (still on the profile)
  shared_rows: number
  overlap_percent: number
  original_dataset: { id: number; name: string }
  new_dataset: { id: number; name: string; owner_name: string; registered_at: string }
}

export interface AlertsState {
  alerts: AlertItem[] // everything (the profile page shows all of these)
  sidebar: AlertItem[] // only those still shown in the side panel
  unread: number // unread alerts in the side panel
  refresh: () => Promise<void>
  markAllRead: () => Promise<void>
  hideFromSidebar: (id: number) => Promise<void> // does NOT delete
  remove: (id: number) => Promise<void> // deletes for good
}

export const AlertsContext = createContext<AlertsState | null>(null)

// Any component can call:  const { sidebar, unread } = useAlerts()
export function useAlerts(): AlertsState {
  const value = useContext(AlertsContext)
  if (!value) throw new Error('useAlerts must be used inside <AlertsProvider>')
  return value
}
