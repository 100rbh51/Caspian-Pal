# Notifications in Caspian Pal

## What works today, without Firebase

The app itself posts notifications (`@capacitor/local-notifications`, see `src/systemNotifications.js`):

| Situation | New message (DM or trip chat) | Trip join request / answer | Like, comment, follow |
| --- | --- | --- | --- |
| That chat is open on screen | Nothing (it is being read) | n/a | n/a |
| App open, any other screen | Banner at the top, Messages tab badge, silent entry in the status bar | Banner, heart badge | Heart badge |
| App in the background, still running | Heads-up status bar notification | Status bar notification | Status bar notification |
| App closed, or stopped by Android | **Nothing until the app is opened again** (then the badges catch up) | same | same |

Tapping any of them opens the exact chat, Explore → Requests, the trip, the profile or the comments.

Android 13 and later ask for the notification permission once, a moment after the first sign-in.
Settings → Notifications in the app (Pause all, Messages, Trip requests, Likes, Comments, New
followers) controls all of this.

The last row is the limit: a notification posted by the app needs the app to be running. Android
stops background apps after a while (sooner with battery saver). Alerts for a closed app need
server push through Firebase Cloud Messaging (FCM). The app is ready for it; these are the steps.

## Turning on server push (FCM)

### 1. Firebase project
1. In the [Firebase console](https://console.firebase.google.com/), create a project (or use one).
2. Add an Android app with package name `me.caspianpal.app`.
3. Download `google-services.json` and put it at `android/app/google-services.json`.
   `android/app/build.gradle` already applies the Google services plugin when that file exists.

### 2. The Capacitor plugin
```sh
npm install @capacitor/push-notifications@^8
npx cap sync android
```
Do not install it without `google-services.json` in place: `PushNotifications.register()` crashes
the app when Firebase is not configured. The app only calls it when step 4 is done too.

### 3. A table for device tokens (Supabase SQL editor)
```sql
create table if not exists public.device_push_tokens (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists device_push_tokens_user_idx on public.device_push_tokens (user_id);
alter table public.device_push_tokens enable row level security;
drop policy if exists "Own push tokens" on public.device_push_tokens;
create policy "Own push tokens" on public.device_push_tokens
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.device_push_tokens to authenticated;
```
(If a phone changes hands, its token moves to the new account on the next sign-in. Because the row
is keyed by token, that upsert needs the previous owner's row gone first; the sender below also
removes tokens FCM reports as unregistered.)

### 4. Switch it on in the app
Add `VITE_FCM_ENABLED=true` to `.env`, then `npm run android:release`.
On start the app asks for permission, registers with FCM and saves the token
(`registerPushNotifications` in `src/systemNotifications.js`).

### 5. The sender (Supabase Edge Function)
Create a function (for example `push-dispatch`) and a Database Webhook that calls it on INSERT into
`direct_messages`, `group_messages` and `notifications`. For each new row the function:

1. Works out who to tell: `recipient_id` (direct message or notification) or every member of
   `group_id` except `sender_id` (trip chat).
2. Skips people whose `profiles.privacy_settings.notifications` has `paused = true`, or the matching
   setting off (`direct_messages`, `trip_requests`, `likes`, `comments`, `new_followers`), and
   senders they blocked or muted.
3. Sends an FCM HTTP v1 message to each of their tokens, with a service account key stored as a
   function secret (never in the app):
   ```json
   {
     "message": {
       "token": "<device token>",
       "notification": { "title": "Asha", "body": "See you at the station" },
       "android": { "notification": { "channel_id": "messages", "icon": "ic_stat_message", "color": "#2563EB", "tag": "user:<sender id>" } },
       "data": { "kind": "chat", "chatKey": "user:<sender id>" }
     }
   }
   ```
   Trip chats use `"chatKey": "group:<group id>"`. Notifications use channel `activity`, icon
   `ic_stat_activity` and `"data": { "kind": "notification", "id": "<id>", "type": "<type>", "trip_id": "<trip id or empty>", "post_id": "<post id or empty>", "actor_id": "<actor id>" }`.
4. Deletes tokens FCM answers with `UNREGISTERED`.

The `data` fields are the same ones the app's own notifications carry, so tapping a server push
opens the same screen. While the app is open, Android hands the push to the app instead of showing
it, and the app's own banner covers that case.
