# Caspian Pal

Caspian helps travellers in India find companions going to the same place, on the same dates and within the same budget. It covers trips with a shared Journey Tracker, a social feed, Reels and stories, and 1-on-1 and group chats.

## Stack

- React 19 and Vite, styled with Tailwind CSS 4. The shared dark theme lives in `src/index.css` and `src/travelTheme.js`.
- Supabase for auth (Google sign-in), Postgres with row-level security, Storage and Realtime.
- Capacitor for the Android app (`me.caspianpal.app`).

## Setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the project's publishable key).
3. In the Supabase SQL Editor, run the files in `supabase/migrations/` in filename order.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Build the production web app into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Lint with oxlint |

## Installable web app

The production web build can be installed from the browser (`public/manifest.webmanifest`, icons in `public/icons/`). `npm run build` also writes `dist/sw.js` from `src/serviceWorker.js`. It caches only the app's own JS and CSS (about 1 MB), so the app opens offline. Photos, videos and Supabase requests always go to the network. The service worker is registered only for production web builds, not in development or in the Android app.

Images are resized to at most 1080 px and re-encoded as WebP or JPEG at about 75% quality before upload (`src/mediaUploadUtils.js`).

## Android

Build the web app, copy it into the Android project, then open the project in Android Studio:

```sh
npm run build
npx cap sync android
npx cap open android
```
