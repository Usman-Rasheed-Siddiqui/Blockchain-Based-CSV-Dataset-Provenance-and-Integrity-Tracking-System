import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from './context'

// Wrap a page in this to make it members-only. Visitors who are not signed in
// are sent to the sign-in page, and come back here afterwards.

export default function RequireLogin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <section className="page-hero" aria-busy="true" />
  if (!user) return <Navigate to="/signin" replace state={{ from: location.pathname }} />
  return <>{children}</>
}
