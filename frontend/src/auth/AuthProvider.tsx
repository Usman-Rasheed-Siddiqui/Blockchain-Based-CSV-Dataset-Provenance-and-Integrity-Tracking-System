import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { AuthContext, type AuthState, type User } from './context'

// Keeps track of who is signed in. The truth lives on the server (the login
// cookie), so on start-up we simply ask the API: "who am I?"

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    api
      .get<{ user: User | null }>('/auth/me/')
      .then(res => !cancelled && setUser(res.data.user))
      .catch(() => !cancelled && setUser(null))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [])

  const signInWithGoogle = useCallback(async (credential: string) => {
    const res = await api.post<{ user: User }>('/auth/google/', { credential })
    setUser(res.data.user)
    return res.data.user
  }, [])

  const signOut = useCallback(async () => {
    await api.post('/auth/logout/')
    setUser(null)
  }, [])

  const value = useMemo<AuthState>(
    () => ({ user, loading, signInWithGoogle, signOut }),
    [user, loading, signInWithGoogle, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
