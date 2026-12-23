# Notifications in Caspian Pal

Caspian Pal alerts people in two ways.

1. **The app's own alerts** (`@capacitor/local-notifications`, `src/systemNotifications.js`). The app
   posts them itself while it is running. They cover new direct and group chat messages, trip
   requests and answers, likes, comments, mentions, new Reels and new followers.
2. **Server push** (Firebase Cloud Messaging, `src/pushNotifications.js`). The database tells the
   `send-push` Edge Function about each new message in a direct message, group chat or travel
   community, and about new Reel activity (see below). The function sends it to the recipients'
   Android phones, even when the app is closed.

| Situation | New message (direct, group or community) |
| --- | --- |
| That chat is open on screen | Nothing (it is being read) |
| App open, any other screen | Banner at the top and a quiet entry in the status bar |
| App in the background | Push from the server (the app's own alert is skipped once a push has reached the phone) |
| App closed, or stopped by Android | Push from the server |

Tapping a notification opens that exact chat, whether the app was running or not. Opening a chat
clears its notification from the status bar. Each chat has one notification at a time: a newer
message replaces the older.

### Who gets a push

The function asks `caspian_push_targets` in the database, which skips:

- the person who sent the message;
- people who blocked or muted the sender (Settings → Privacy, Blocked accounts and Muted accounts);
- people with notifications paused, or with the Messages notification turned off;
- phones where that chat is muted (Mute in the chat list). Mutes are kept on each phone, so the phone
  sends its muted chats with its push registration;
- messages more than 10 minutes old, for example rows copied in by a migration.

With Message sound off (Settings → Chat and messages, on that phone), its pushes go to the quiet channel.

### Reel activity

`supabase/migrations/20261231090000_reels_phase3.sql` adds Reel notifications: likes, comments,
replies, @mentions (in captions and comments) and new Reels from people you follow. Database
triggers write them into `public.notifications`, and a statement trigger on that table
(`caspian_push_on_insert`, `caspian_dispatch_activity_push`) sends `send-push` one call per batch
with `{ "table": "notifications", "ids": [...] }`. `caspian_push_activity_targets` (service role only)
then picks the phones. It follows the same rules as the app: pause, each kind's setting (Likes &
comments, Mentions, New Reels), blocks and mutes, and the "Only from verified travellers" and "Mute
people you don't follow" filters. It skips notices already read or more than 10 minutes old.

These pushes go to the Activity channel with the tag `notification:<id>`. Tapping one opens that Reel,
with its comments open on the comment it is about. Other activity (post likes, follows, trip
requests) is still shown only by the app's own alerts.

### Signing out

Signing out deletes this phone's token on the server, then at Firebase. If the app finds out later
that the account was signed out (on another phone, or the session expired), it deletes the token at
Firebase, so any copy on the server stops working and is removed on the next send. Signing in with
another account on the same phone moves the token to that account.

## Turning on server push

Everything is in the code. These steps connect it to your Firebase and Supabase projects.

### 1. Firebase project and the Android app

1. In the [Firebase console](https://console.firebase.google.com/), create a project (or use one).
2. Add an Android app with package name `me.caspianpal.app`.
3. Download `google-services.json` and put it at `android/app/google-services.json`. It is
   git-ignored, so each copy of the project adds its own.
   - `android/app/build.gradle` applies the Google services plugin only when that file exists.
   - `vite.config.js` builds the app with push turned on only when the file exists.
   - Without it, everything builds and works as before, without push.
   - `VITE_FCM_ENABLED=false` in `.env` turns push off even with the file there.
4. Rebuild the app: `npm run android:release` (or `npm run android:apk`).

### 2. Database

Run `supabase/migrations/20261231050000_push_notifications.sql` in the Supabase SQL Editor. It is
safe to run more than once. It adds:

| What | For |
| --- | --- |
| `public.user_push_tokens` | One row per phone. People can read and delete only their own. |
| `caspian_register_push_token(...)` | The app saves its token, muted chats and sound setting. |
| `caspian_push_targets(table, id)` | Who to tell about a new message, with title and text (service role only). |
| `caspian_push_report(sent, invalid)` | Deletes tokens Firebase rejected, marks phones a push reached (service role only). |
| `caspian_push_on_insert` triggers | On `direct_messages`, `group_messages` and `travel_community_messages`: call `send-push` through `pg_net`. |

The triggers call the function only once both Vault secrets below exist, so nothing is sent before
setup is finished, and a message is always saved even if the call fails.

### 3. Vault secrets (SQL Editor)

```sql
-- The address of the function (your project ref is in Project Settings → General).
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-push', 'send_push_url');
-- A random shared secret: the function accepts calls only with it.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'send_push_secret');
-- Copy it for step 4 (do not share it):
select decrypted_secret from vault.decrypted_secrets where name = 'send_push_secret';
```

To change one later: `select vault.update_secret(id, 'new value') from vault.secrets where name = 'send_push_url';`

### 4. Edge Function

1. In the Firebase console: Project settings → Service accounts → Generate new private key. Keep
   the file outside the project folder, or delete it once the secret is set.
2. Set the function's secrets and deploy it (Supabase CLI, logged in and linked to the project):

```sh
supabase secrets set FIREBASE_SERVICE_ACCOUNT_JSON="$(cat path/to/service-account.json)"
supabase secrets set PUSH_WEBHOOK_SECRET=<the send_push_secret value from step 3>
supabase functions deploy send-push --no-verify-jwt
```

`--no-verify-jwt` is needed because the database calls the function with `PUSH_WEBHOOK_SECRET`,
not a user's session. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase.

### 5. Check it

1. Install the new APK, sign in and allow notifications.
2. In the SQL Editor, `select user_id, platform, updated_at from public.user_push_tokens;` shows the phone.
3. Close the app on that phone and send it a message from another account. The notification should
   arrive within seconds. Tap it: the chat opens.
4. If nothing arrives, check Edge Functions → send-push → Logs, and
   `select status_code, content from net._http_response order by created desc limit 10;`.

## Privacy

The title and the first 180 characters of each message go through Google's Firebase servers to reach
the phone, and show on the lock screen unless the phone hides notification content. Media, polls,
locations and files show only as "Sent a photo", "Shared a location" and similar. The function keeps no copy of anything it sends.
