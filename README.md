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

The Android app (`me.caspianpal.app`) wraps the same web build with Capacitor. Google sign-in returns to the app through `me.caspianpal.app://login-callback`, which must be listed in Supabase under Auth > URL Configuration > Redirect URLs.

| Command | What it does |
| --- | --- |
| `npm run android:sync` | Build the web app and copy it into `android/` |
| `npm run android:open` | Open the project in Android Studio |
| `npm run android:apk` | Build an installable debug APK: `android/app/build/outputs/apk/debug/app-debug.apk` |
| `npm run android:release` | Build the release APK (shrunk with R8): `android/app/build/outputs/apk/release/` |
| `npm run android:bundle` | Build the release AAB for Google Play: `android/app/build/outputs/bundle/release/app-release.aab` |

Release builds are signed only when `android/keystore.properties` exists. Create the upload key once and keep both files out of git (they are already ignored) and backed up:

```sh
keytool -genkeypair -v -keystore android/caspian-upload.jks -alias caspian -keyalg RSA -keysize 2048 -validity 10000
```

```properties
# android/keystore.properties
storeFile=caspian-upload.jks
storePassword=your-store-password
keyAlias=caspian
keyPassword=your-key-password
```

Gradle needs JDK 21 and the Android SDK (installed with Android Studio).
