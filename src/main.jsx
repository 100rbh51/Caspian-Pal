import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import './index.css';
import './desktop/desktop.css';
import ErrorBoundary from './ErrorBoundary.jsx'
import Root from './Root.jsx'
import { applyTheme } from './devicePrefs.js'

// Dark or Light, before the first paint.
applyTheme()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
)

// Offline support for the installed web app. The Android app already ships its files, and the
// dev server must never be cached, so the service worker is registered for production web only.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => {
      console.warn('Offline support is unavailable:', error?.message || error)
    })
  })
}
