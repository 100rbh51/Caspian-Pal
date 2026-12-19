# Caspian Pal – Phase 3 setup and patches

I could not see your existing `App.jsx`, `ProfileSection.jsx`, `MessagesSection.jsx`, `ReelsSection.jsx`,
`SearchSection.jsx`, `index.css` or `index.html`. To avoid breaking Feed/Stories/Reels/Auth/Settings,
those files get small patches below instead of full rewrites. If you paste them, I can return complete files.

New files (already created): `src/socialHelpers.js`, `src/UserLink.jsx`, `src/PublicProfileSection.jsx`,
`src/ConnectSection.jsx`, `src/ShareTray.jsx`.

Assumptions (edit the `T` table map at the top of `src/socialHelpers.js` if yours differ):
`./supabaseClient` exports `supabase`; tables `profiles, follows(follower_id, following_id),
notifications(user_id, actor_id, type, is_read), conversations, conversation_members(conversation_id, user_id),
posts, reels, stories`.

---

## 0. Supabase SQL (run once in the SQL editor)

```sql
alter table profiles add column if not exists interests text[] default '{}';
alter table profiles add column if not exists buddy_modes text[] default '{}';

alter table conversations add column if not exists name text;
alter table conversations add column if not exists description text;
alter table conversations add column if not exists interest text;
alter table conversations add column if not exists created_by uuid references auth.users(id);

alter table notifications add column if not exists actor_id uuid references auth.users(id);
alter table notifications add column if not exists type text;
```

RLS you will likely need (adjust to your existing policies):

```sql
-- anyone signed in can see groups and join themselves
create policy "groups readable" on conversations for select using (is_group = true or exists (
  select 1 from conversation_members m where m.conversation_id = id and m.user_id = auth.uid()));
create policy "create conversations" on conversations for insert with check (auth.uid() = created_by);
create policy "join as self" on conversation_members for insert with check (auth.uid() = user_id);
-- creating a 1:1 DM adds the other person too; allow it for conversations you created
create policy "creator adds members" on conversation_members for insert with check (
  exists (select 1 from conversations c where c.id = conversation_id and c.created_by = auth.uid()));
create policy "members readable" on conversation_members for select using (true);
create policy "notify others" on notifications for insert with check (auth.uid() = actor_id);
```

---

## 1. Android status-bar fix

**index.html** – replace the viewport meta:

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#ffffff" />
```

**src/index.css** – add at the bottom:

```css
:root { --safe-top: max(env(safe-area-inset-top), 28px); }
.safe-top { padding-top: var(--safe-top); }
.no-scrollbar::-webkit-scrollbar { display: none; }
.no-scrollbar { scrollbar-width: none; }
```

**Every sticky/fixed top header** (App.jsx, ProfileSection, MessagesSection, ReelsSection, SearchSection, Settings…):
add `pt-[max(env(safe-area-inset-top),28px)]` to its className, e.g.

```jsx
<header className="sticky top-0 z-30 bg-white ... pt-[max(env(safe-area-inset-top),28px)] pb-2">
```

For full-screen overlays whose header is `absolute top-0` (Reels, Stories viewer), use the same class on the header row.

---

## 2. App.jsx wiring (navigation, public profile, DM, calls)

```jsx
import ConnectSection from './ConnectSection';
import PublicProfileSection from './PublicProfileSection';
import UserLink from './UserLink';

// state (next to your existing tab state)
const [profileId, setProfileId] = useState(null);      // public profile being viewed
const [dmTarget, setDmTarget] = useState(null);        // { userId, call: null|'audio'|'video' }
const [prevTab, setPrevTab] = useState('feed');

const openProfile = (id) => { setPrevTab(tab); setProfileId(id); };
const openDM = (userId, call = null) => {
  setProfileId(null);
  setDmTarget({ userId, call });
  setTab('messages');                                   // use your real tab key
};
```

Add a `Connect` item to the bottom nav array and render:

```jsx
{ key: 'connect', label: 'Connect', icon: '🤝' }   // in your nav items

{profileId ? (
  <PublicProfileSection
    me={user}
    userId={profileId}
    onBack={() => setProfileId(null)}
    onMessage={(id) => openDM(id)}
    onCall={(id, type) => openDM(id, type)}
  />
) : (
  <>
    {tab === 'connect' && (
      <ConnectSection me={user} onOpenProfile={openProfile} onMessage={(id) => openDM(id)}
        onOpenGroup={(cid) => { setDmTarget({ conversationId: cid }); setTab('messages'); }} />
    )}
    {/* your existing tabs unchanged */}
  </>
)}
```

Clickable users in the Feed, comments, stories list, notifications: replace the avatar and username markup with

```jsx
<UserLink user={post.profiles} onOpenProfile={openProfile} />
```

Pass `onOpenProfile={openProfile}` to `ProfileSection`, `SearchSection` and `MessagesSection`.
In `SearchSection` and `ProfileSection` (followers/following lists) use `UserLink` the same way.

**Notifications – Follow Back / Accept button** (inside your notification row):

```jsx
import { isFollowing, toggleFollow } from './socialHelpers';

// when loading notifications, for each type === 'follow' compute: n.iFollowBack = await isFollowing(user.id, n.actor_id)
{n.type === 'follow' && (
  <button
    onClick={async () => {
      await toggleFollow(user.id, n.actor_id, n.iFollowBack);
      setNotifs((list) => list.map((x) => x.id === n.id ? { ...x, iFollowBack: !x.iFollowBack } : x));
    }}
    className="px-3 py-1 rounded-md bg-indigo-600 text-white text-xs font-semibold"
  >
    {n.iFollowBack ? 'Following' : 'Follow Back'}
  </button>
)}
```

---

## 3. MessagesSection.jsx – open a thread and start a call from outside

Add props `target` (the `dmTarget` object) and `onTargetHandled`:

```jsx
import { getOrCreateDM } from './socialHelpers';

export default function MessagesSection({ /* existing props */, target, onTargetHandled }) {
  useEffect(() => {
    if (!target) return;
    (async () => {
      try {
        const convoId = target.conversationId || (await getOrCreateDM(user.id, target.userId));
        await refreshConversations?.();     // your existing list loader, if you have one
        openThread(convoId);                // your existing function/state setter that selects a thread
        if (target.call) {
          // wait one tick so the thread UI + your WebRTC hooks are mounted
          setTimeout(() => startCall(target.call), 300);   // your existing call starter: 'audio' | 'video'
        }
      } finally {
        onTargetHandled?.();
      }
    })();
  }, [target]);
```

In App.jsx: `<MessagesSection ... target={dmTarget} onTargetHandled={() => setDmTarget(null)} />`.
Rename `openThread` / `startCall` / `refreshConversations` to whatever your file already uses.

---

## 4. Share modal (App.jsx and ReelsSection.jsx)

Keep your friend-DM list. At the bottom of the modal, inside the same sheet container:

```jsx
import ShareTray from './ShareTray';

<ShareTray
  me={user}
  item={{ id: post.id, media_url: post.media_url, media_type: post.media_type, caption: post.caption }}
  onDone={() => setShareOpen(false)}
/>
```

In `ReelsSection.jsx` pass `media_url: reel.video_url` and `media_type: 'video'`.
