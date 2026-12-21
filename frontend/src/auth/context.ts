import { createContext, useContext } from 'react'

export interface User {
  id: number
  email: string
  full_name: string
  avatar_url: string
}

export interface AuthState {
  user: User | null
  loading: boolean // true until we know whether someone is signed in
  signInWithGoogle: (credential: string) => Promise<User>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

// Any component can call:  const { user, signOut } = useAuth()
export function useAuth(): AuthState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
