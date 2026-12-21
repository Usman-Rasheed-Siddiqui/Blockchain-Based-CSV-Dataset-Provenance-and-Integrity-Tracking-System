import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import './styles/theme.css'
import App from './App.tsx'
import { AlertsProvider } from './alerts/AlertsProvider'
import { AuthProvider } from './auth/AuthProvider'
import { ToastProvider } from './site/Toast'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AlertsProvider>
            <App />
          </AlertsProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
)
