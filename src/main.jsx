import { StrictMode, startTransition } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import './fonts.css';
import './index.css';
import './desktop/desktop.css';
import ErrorBoundary from './ErrorBoundary.jsx'
import Root from './Root.jsx'
import { applyTheme } from './devicePrefs.js'

// Dark or Light, before the first paint.
applyTheme()

const container = document.getElementById('root')
const tree = (
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>
)
document.getElementById('cp-boot')?.remove()
// The website arrives already written into the page; the app always starts from nothing.
if (container.hasAttribute('data-prerendered') && document.documentElement.hasAttribute('data-site')) {
  // In slices, so a tap or a scroll is never stuck behind it.
  startTransition(() => { hydrateRoot(container, tree) })
} else {
  container.removeAttribute('data-prerendered')
  createRoot(container).render(tree)
}

// Offline support for the installed web app. The Android app already ships its files, and the
// dev server must never be cached, so the service worker is registered for production web only.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => {
      console.warn('Offline support is unavailable:', error?.message || error)
    })
  })
}
