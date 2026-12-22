import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api, clearSession, isAuthError, type Staff } from '../api/api'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string

interface AuthState {
  staff: Staff | null
  loading: boolean
  signingIn: boolean
  loginError: string | null
  signOut: () => void
  renderSignInButton: (el: HTMLElement) => void
}

const AuthContext = createContext<AuthState>({
  staff: null,
  loading: true,
  signingIn: false,
  loginError: null,
  signOut: () => {},
  renderSignInButton: () => {},
})

export function useAuth() {
  return useContext(AuthContext)
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: Record<string, unknown>) => void
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void
          prompt: () => void
        }
      }
    }
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<Staff | null>(null)
  const [loading, setLoading] = useState(true)
  const [signingIn, setSigningIn] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)
  const initializedRef = useRef(false)

  useEffect(() => {
    const cachedStaff = localStorage.getItem('staff')
    const idToken = localStorage.getItem('idToken')
    if (cachedStaff && idToken) {
      setStaff(JSON.parse(cachedStaff))
      setLoading(false)
      return
    }

    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => {
      window.google?.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response: { credential: string }) => {
          setLoginError(null)
          setSigningIn(true)
          try {
            const result = await api.login(response.credential)
            localStorage.setItem('staff', JSON.stringify(result))
            // A forced logout (expired token) does a full page reload without
            // changing the URL, so e.g. /menu or /bill/5 stays in the address
            // bar. The router isn't mounted yet at this point (Login has no
            // BrowserRouter around it) -- resetting the URL here, before
            // setStaff swaps in the authenticated Shell that mounts a fresh
            // BrowserRouter, makes it land on Billing instead of wherever the
            // session happened to expire.
            window.history.replaceState(null, '', '/')
            setStaff(result)
          } catch (err) {
            console.error(err)
            clearSession()
            // Only blame the account when the backend actually said so --
            // anything else (server unreachable, a script error) shows the
            // real reason, so a backend outage doesn't look like a wrong
            // email in the Staff sheet.
            const message = err instanceof Error ? err.message : String(err)
            setLoginError(
              isAuthError(message)
                ? 'Sign-in failed: this Google account is not an authorized staff account.'
                : `Sign-in failed: ${message}`,
            )
          } finally {
            setSigningIn(false)
          }
        },
      })
      initializedRef.current = true
      setLoading(false)
    }
    document.body.appendChild(script)
  }, [])

  const signOut = () => {
    clearSession()
    // Google's Identity Services button ties its internal state to the
    // credential already used in this page load, so re-rendering it into
    // a fresh div after sign-out often stays blank. A full reload gives
    // it a clean slate, same as a first visit.
    window.location.reload()
  }

  // Renders Google's button into el once. Login's ref callback fires on
  // every re-render, and each renderButton call replaced the button's
  // iframe again (3 times on a normal load) -- re-rendering only when the
  // container element itself changes avoids that churn.
  const renderedIntoRef = useRef<HTMLElement | null>(null)
  const renderSignInButton = (el: HTMLElement) => {
    if (renderedIntoRef.current === el) return
    if (initializedRef.current && window.google) {
      window.google.accounts.id.renderButton(el, { theme: 'filled_black', shape: 'pill', size: 'large', text: 'signin_with', width: 300 })
      renderedIntoRef.current = el
    }
  }

  return (
    <AuthContext.Provider value={{ staff, loading, signingIn, loginError, signOut, renderSignInButton }}>
      {children}
    </AuthContext.Provider>
  )
}
