import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { useAuth } from '../auth/context'
import { AlertsContext, type AlertItem, type AlertsState } from './context'

// Keeps the signed-in researcher's alerts. The server is the source of truth;
// here we just hold a copy so the header badge, the side panel and the profile
// page all show the same thing.

const fetchAlerts = () => api.get<{ alerts: AlertItem[] }>('/alerts/').then(res => res.data.alerts)

export function AlertsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id
  // remember WHOSE alerts these are, so another person signing in on the same
  // browser can never see them, not even for a moment
  const [data, setData] = useState<{ userId: number; list: AlertItem[] } | null>(null)

  useEffect(() => {
    if (userId === undefined) return
    let cancelled = false
    fetchAlerts()
      .then(list => !cancelled && setData({ userId, list }))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  const alerts = useMemo(() => (data && data.userId === userId ? data.list : []), [data, userId])

  const refresh = useCallback(async () => {
    if (userId === undefined) return
    const list = await fetchAlerts()
    setData({ userId, list })
  }, [userId])

  const markAllRead = useCallback(async () => {
    if (userId === undefined) return
    setData(d => d && { ...d, list: d.list.map(a => ({ ...a, is_read: true })) })
    try {
      await api.post('/alerts/mark-read/')
    } catch {
      // not important: the badge is just a hint
    }
  }, [userId])

  const hideFromSidebar = useCallback(
    async (id: number) => {
      // update the screen at once, then tell the server
      setData(d => d && { ...d, list: d.list.map(a => (a.id === id ? { ...a, in_sidebar: false, is_read: true } : a)) })
      try {
        await api.post(`/alerts/${id}/hide/`)
      } catch (e) {
        await refresh().catch(() => {})
        throw e
      }
    },
    [refresh],
  )

  const remove = useCallback(async (id: number) => {
    await api.delete(`/alerts/${id}/`) // wait for the server: this one is permanent
    setData(d => d && { ...d, list: d.list.filter(a => a.id !== id) })
  }, [])

  const value = useMemo<AlertsState>(() => {
    const sidebar = alerts.filter(a => a.in_sidebar)
    return {
      alerts,
      sidebar,
      unread: sidebar.filter(a => !a.is_read).length,
      refresh,
      markAllRead,
      hideFromSidebar,
      remove,
    }
  }, [alerts, refresh, markAllRead, hideFromSidebar, remove])

  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>
}
