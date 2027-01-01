// Chooses between the caspianpal.me website and the app (rules in src/website/siteRoute.js) and
// moves between them without a reload. The app's code loads only when the app opens, so the
// website paints fast; the Android app always opens the app.
import { Suspense, lazy, useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import LandingPage from './website/LandingPage.jsx'
import { APP_PATH, onRouteChange, routeFor } from './website/siteRoute.js'

const App = lazy(() => import('./App.jsx'))

const SITE_ORIGIN = 'https://caspianpal.me'
const SITE_TITLE = typeof document === 'undefined' ? 'Caspian Pal' : document.title
// No window while the website is rendered at build time.
const currentRoute = () => (typeof window === 'undefined' ? 'site' : routeFor(window.location, { native: Capacitor.isNativePlatform() }))

// Same markup as the launch splash in index.html, so the hand-over to the app can't be seen.
function LaunchFallback() {
  return (
    <div className="cp-launch" aria-hidden="true">
      <img className="cp-launch-logo" src={`${import.meta.env.BASE_URL}app-logo.png`} alt="" width="160" height="160" />
    </div>
  )
}

export default function Root() {
  const [route, setRoute] = useState(currentRoute)

  useEffect(() => onRouteChange(() => setRoute(currentRoute())), [])

  // The page's title, canonical address and backdrop follow the experience on screen.
  useEffect(() => {
    const site = route === 'site'
    document.documentElement.toggleAttribute('data-site', site)
    document.title = site ? SITE_TITLE : 'Caspian Pal'
    if (Capacitor.isNativePlatform()) return
    const canonical = document.querySelector('link[rel="canonical"]')
    if (canonical) canonical.setAttribute('href', `${SITE_ORIGIN}${site ? '/' : APP_PATH}`)
  }, [route])

  return (
    <Suspense fallback={<LaunchFallback />}>
      {route === 'site' ? <LandingPage /> : <App />}
    </Suspense>
  )
}
