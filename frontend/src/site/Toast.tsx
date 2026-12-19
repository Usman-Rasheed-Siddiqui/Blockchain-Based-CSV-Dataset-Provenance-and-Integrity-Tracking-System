import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

// A small message that pops up at the bottom of the screen and goes away
// by itself. Any page can call:  const toast = useToast();  toast('Saved')

const ToastContext = createContext<(message: string) => void>(() => {})

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('')
  const [visible, setVisible] = useState(false)
  const timer = useRef(0)

  const notify = useCallback((text: string) => {
    setMessage(text)
    setVisible(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setVisible(false), 2200)
  }, [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className={`toast${visible ? ' show' : ''}`} role="status" aria-live="polite">
        <span className="toast-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        {message}
      </div>
    </ToastContext.Provider>
  )
}
