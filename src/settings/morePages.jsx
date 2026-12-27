// Notifications, Trips and Explore, Chat and messages, Appearance, Storage and data, and
// Additional resources.
import React, { useCallback, useEffect, useState } from 'react';
import {
  AtSign, Bell, BellOff, BookOpen, CheckCheck, Compass, Database, Download, Eraser, FileText, Gauge, Headset,
  Heart, Info, Keyboard, LifeBuoy, Lock, Luggage, MessageSquareHeart, Moon, Palette, ShieldCheck,
  SlidersHorizontal, Star, Sun, UserPlus, Users, Volume2, Wifi
} from 'lucide-react';
import MessagesIcon from '../MessagesIcon';
import ReelsIcon from '../ReelsIcon';
import { isMissingSchemaError, GENDER_PREFERENCES, TRIP_TYPE_CATALOG, hostGenderAllows } from '../tripUtils';
import { userError } from '../userMessages';
import { setDevicePref, setTheme, useDevicePrefs, useTheme } from '../devicePrefs';
import {
  ActionButton, Actions, AddPeople, ChoiceList, ConfirmDialog, Empty, Lead, LinkRow, LoadState, Note, PersonRow,
  SettingsSection, ToggleRow
} from './settingsKit';
import { messageRuleLabel, saveJsonFile, todayStamp, useSettings } from './settingsContext';
import { usePeople } from './settingsHooks';
import UpiIdField from '../trips/UpiIdField';

/* ---------------- Notifications ---------------- */

export function NotificationsPage() {
  const { settings, saveNotifications, savePrivacy, go } = useSettings();
  const prefs = settings.notifications;
  const paused = Boolean(prefs.paused);
  const flip = (key) => void saveNotifications({ [key]: prefs[key] === false });
  const likesOn = prefs.likes !== false || prefs.comments !== false;
  return (
    <>
      <Lead>Choose what Caspian Pal tells you about. Your choices apply on every device you use.</Lead>
      <ToggleRow id="pause-all" icon={BellOff} label="Pause all" description="No notifications until you turn this off. Badges still count." checked={paused} onChange={() => void saveNotifications({ paused: !paused })} />
      <SettingsSection title="Filters" footer="Filters apply to likes, comments, mentions, follows and story likes. Trip requests and messages always come through.">
        <ToggleRow id="only-verified" icon={ShieldCheck} label="Only from verified travellers" description="Hide activity from people without the blue badge." checked={Boolean(prefs.only_verified)} disabled={paused} onChange={() => void saveNotifications({ only_verified: !prefs.only_verified })} />
        <ToggleRow id="only-following" icon={Users} label="Mute people you don’t follow" description="Hide activity from people you don’t follow." checked={Boolean(prefs.only_following)} disabled={paused} onChange={() => void saveNotifications({ only_following: !prefs.only_following })} />
      </SettingsSection>
      <SettingsSection title="Preferences">
        <ToggleRow id="notify-messages" icon={MessagesIcon} label="Direct messages" description="New messages and message requests." checked={prefs.direct_messages !== false} disabled={paused} onChange={() => flip('direct_messages')} />
        <ToggleRow id="notify-trip-requests" icon={Luggage} label="Trip join requests" description="Requests to join trips you host, and answers to yours." checked={prefs.trip_requests !== false} disabled={paused} onChange={() => flip('trip_requests')} />
        <ToggleRow id="notify-trip-updates" icon={Compass} label="Trip updates" description="When a host moves a trip you’re on to its next stage." checked={prefs.journey_updates !== false} disabled={paused} onChange={() => flip('journey_updates')} />
        <ToggleRow id="notify-likes" icon={Heart} label="Likes & comments" description="Likes and comments on your posts, Reels and stories." checked={likesOn} disabled={paused} onChange={() => void saveNotifications({ likes: !likesOn, comments: !likesOn })} />
        <ToggleRow id="notify-mentions" icon={AtSign} label="Mentions" description="When someone mentions you in a Reel or a comment." checked={prefs.mentions !== false} disabled={paused} onChange={() => flip('mentions')} />
        <ToggleRow id="notify-followers" icon={UserPlus} label="New followers" description="When someone follows you or asks to." checked={prefs.new_followers !== false} disabled={paused} onChange={() => flip('new_followers')} />
        <ToggleRow id="notify-new-reels" icon={ReelsIcon} label="New Reels" description="When people you follow post a Reel." checked={prefs.new_reels !== false} disabled={paused} onChange={() => flip('new_reels')} />
      </SettingsSection>
      <SettingsSection title="Reminders">
        <ChoiceList
          id="daily-reminder"
          label="Daily time reminder"
          value={settings.daily_usage_reminder || 'off'}
          onChange={(value) => void savePrivacy('daily_usage_reminder', value)}
          options={[['off', 'Off'], ['15m', 'After 15 minutes a day'], ['30m', 'After 30 minutes a day'], ['1h', 'After 1 hour a day']]}
        />
      </SettingsSection>
      <div className="pt-2"><LinkRow id="chat-alerts-link" icon={Volume2} label="Message sound and banners" onClick={() => go('chat')} /></div>
    </>
  );
}

/* ---------------- Trips and Explore ---------------- */

export function TripsExplorePage() {
  const { supabase, profile, settings, savePrivacy, onOpenPreferences, go } = useSettings();
  const defaults = settings.trip_defaults;
  const hostGender = profile?.gender || '';
  const topics = settings.feed_topics?.length || 0;
  return (
    <>
      <LinkRow id="travel-preferences" icon={SlidersHorizontal} label="Travel preferences" description="Your budget, pace, interests and preferred regions." onClick={onOpenPreferences} />
      <SettingsSection title="New trip defaults" footer="Create trip starts with these. You can still change them for each trip.">
        <ChoiceList
          id="default-gender"
          label="Who can join new trips"
          value={defaults.gender_preference}
          onChange={(value) => void savePrivacy('trip_defaults', { ...defaults, gender_preference: value })}
          options={GENDER_PREFERENCES.map((option) => [
            option,
            option,
            option === 'Anyone' ? 'Open to all travellers.' : '',
            hostGenderAllows(hostGender, option) ? '' : `Hosted by ${option === 'Girls Only' ? 'women' : 'men'} only${hostGender ? '' : '. Add your gender in Edit profile'}.`
          ])}
        />
        <ToggleRow id="default-trusted" icon={ShieldCheck} label="Extra trusted travellers only" description="New trips accept requests only from people who have completed a Caspian Pal trip. Everyone already needs a verified government ID." checked={Boolean(defaults.trusted_only)} onChange={() => void savePrivacy('trip_defaults', { ...defaults, trusted_only: !defaults.trusted_only })} />
      </SettingsSection>
      <SettingsSection id="upi" title="Trip payments" footer="Used only to open the payer's UPI app when you settle trip expenses.">
        <div className="px-4 py-1.5"><UpiIdField supabase={supabase} /></div>
      </SettingsSection>
      <SettingsSection title="Trip requests">
        <LinkRow id="trip-requests-link" icon={Luggage} label="Who can request to join your trips" value="Verified ID" onClick={() => go('trip-dms')} />
      </SettingsSection>
      <SettingsSection title="Home feed">
        <LinkRow id="feed-topics" icon={Compass} label="Feed topics" description="Travel topics to see more of on Home." value={topics ? `${topics}` : 'All'} onClick={() => go('feed-topics')} />
        <LinkRow id="favorites" icon={Star} label="Favorites" description="People whose posts you see first." onClick={() => go('favorites')} />
      </SettingsSection>
    </>
  );
}

export function FeedTopicsPage() {
  const { settings, savePrivacy } = useSettings();
  const selected = settings.feed_topics || [];
  // Every trip type, and any of your own from Travel preferences.
  const topics = [...new Set([...TRIP_TYPE_CATALOG, ...selected])];
  return (
    <>
      <Lead>Pick topics to see more of in Home recommendations.</Lead>
      <div className="flex flex-wrap gap-2 px-4 py-2" data-setting="feed-topic-chips">
        {topics.map((topic) => {
          const on = selected.includes(topic);
          return (
            <button key={topic} type="button" aria-pressed={on} onClick={() => void savePrivacy('feed_topics', on ? selected.filter((item) => item !== topic) : [...selected, topic])} className={`rounded-full border px-3.5 py-2 text-sm font-semibold transition active:scale-95 ${on ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.12] text-cp-ink'} cp-hit`}>
              {topic}
            </button>
          );
        })}
      </div>
      <Actions><ActionButton tone="secondary" disabled={!selected.length} onClick={() => void savePrivacy('feed_topics', [], { ok: 'Feed topics reset.' })}>Reset topics</ActionButton></Actions>
    </>
  );
}

export function FavoritesPage() {
  const { supabase, userId, toast, onSocialChanged } = useSettings();
  const [ids, setIds] = useState([]);
  const [state, setState] = useState('loading');
  const [busyId, setBusyId] = useState('');
  const people = usePeople(ids);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('user_favorites').select('favorite_id').eq('user_id', userId);
    if (error) { setState(isMissingSchemaError(error) ? 'missing' : 'error'); return; }
    setIds((data || []).map((row) => row.favorite_id));
    setState('ready');
  }, [supabase, userId]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  const change = async (person, adding) => {
    setBusyId(person.id);
    const { error } = adding
      ? await supabase.from('user_favorites').insert({ user_id: userId, favorite_id: person.id })
      : await supabase.from('user_favorites').delete().eq('user_id', userId).eq('favorite_id', person.id);
    setBusyId('');
    if (error && error.code !== '23505') { toast(userError('Could not update Favorites.', error), 'error'); return; }
    setIds((current) => (adding ? [...new Set([...current, person.id])] : current.filter((id) => id !== person.id)));
    toast(adding ? `${person.username || 'account'} added to Favorites.` : `${person.username || 'account'} removed from Favorites.`);
    onSocialChanged();
  };
  return (
    <>
      <Lead>Posts and Reels from Favorites show higher in Home. They aren’t told.</Lead>
      <AddPeople excludeIds={ids} actionLabel="Add" busyId={busyId} onAdd={(person) => void change(person, true)} />
      <SettingsSection title={ids.length ? `${ids.length} favorite${ids.length === 1 ? '' : 's'}` : ''}>
        <LoadState state={state === 'ready' ? (people.status === 'ready' ? '' : people.status) : state} what="your Favorites" onRetry={() => void load()} />
        {state === 'ready' && people.status === 'ready' && (people.rows.length
          ? people.rows.map((person) => <PersonRow key={person.id} person={person} actionLabel="Remove" busy={busyId === person.id} onAction={() => void change(person, false)} />)
          : <Empty>No favorites yet. Search above to add people.</Empty>)}
      </SettingsSection>
    </>
  );
}

/* ---------------- Chat and messages ---------------- */

async function collectChats(supabase, userId) {
  const fetchAll = async (table, column) => {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from(table).select('*').eq(column, userId)
        .order('created_at', { ascending: true }).range(offset, offset + 999);
      if (error) {
        if (isMissingSchemaError(error)) return rows;
        throw error;
      }
      rows.push(...(data || []));
      if (!data || data.length < 1000) return rows;
    }
  };
  const [sent, received, tripChat] = await Promise.all([
    fetchAll('direct_messages', 'sender_id'),
    fetchAll('direct_messages', 'recipient_id'),
    fetchAll('group_messages', 'sender_id')
  ]);
  const partnerIds = [...new Set([...sent.map((row) => row.recipient_id), ...received.map((row) => row.sender_id)].filter(Boolean))];
  const { data: partners } = partnerIds.length
    ? await supabase.from('profiles').select('id,username,full_name').in('id', partnerIds)
    : { data: [] };
  const names = new Map((partners || []).map((person) => [person.id, person.username || person.full_name || person.id]));
  const conversations = {};
  [...sent, ...received].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).forEach((row) => {
    const partnerId = row.sender_id === userId ? row.recipient_id : row.sender_id;
    const key = `${names.get(partnerId) || partnerId}`;
    (conversations[key] ||= []).push({
      from: row.sender_id === userId ? 'you' : key,
      text: row.body ?? row.content ?? row.text ?? '',
      media: row.media_url || row.media_path || undefined,
      sent_at: row.created_at
    });
  });
  return { exported_at: new Date().toISOString(), app: 'Caspian Pal', direct_messages: conversations, trip_chat_messages_you_sent: tripChat };
}

export function ChatPage() {
  const { supabase, userId, settings, savePrivacy, saveNotifications, chatInbox, toast, go, onChatDataCleared } = useSettings();
  const device = useDevicePrefs();
  const [busy, setBusy] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const mutedCount = chatInbox?.muted?.size || 0;
  const deletedCount = Object.keys(chatInbox?.cleared || {}).length;

  const exportChats = async () => {
    if (busy) return;
    setBusy('export');
    try {
      const result = await saveJsonFile(`caspian-pal-chats-${todayStamp()}.json`, await collectChats(supabase, userId));
      if (result !== 'cancelled') toast('Your chats are ready.');
    } catch (error) {
      toast(userError('Could not export your chats.', error), 'error');
    } finally {
      setBusy('');
    }
  };
  const clearLocalChats = () => {
    chatInbox?.restoreCleared();
    try {
      window.localStorage.removeItem(`caspian.dm.hidden.${userId}`);
    } catch {
      // Storage unavailable: nothing was saved to clear.
    }
    onChatDataCleared();
    setConfirmClear(false);
    toast('Deleted chats and hidden messages are back.');
  };

  return (
    <>
      <SettingsSection title="Notifications">
        <ToggleRow id="message-sound" icon={Volume2} label="Message sound" description="Play a sound for new messages while you’re in the app, and a sound with phone notifications." checked={device.messageSound} onChange={() => setDevicePref('messageSound', !device.messageSound)} />
        <ToggleRow id="message-banners" icon={Bell} label="In-app banners" description="Show a banner at the top of the screen when a message arrives." checked={device.messageBanners} onChange={() => setDevicePref('messageBanners', !device.messageBanners)} />
        <ToggleRow id="message-notifications" icon={MessagesIcon} label="Message notifications" description="Get notified about new messages at all." checked={settings.notifications.direct_messages !== false && !settings.notifications.paused} disabled={Boolean(settings.notifications.paused)} onChange={() => void saveNotifications({ direct_messages: settings.notifications.direct_messages === false })} />
        <LinkRow id="muted-chats" icon={BellOff} label="Muted chats" value={mutedCount ? `${mutedCount}` : 'None'} onClick={() => go('mute-block')} />
      </SettingsSection>
      <SettingsSection title="Message controls" footer="Chats from people you aren’t connected to wait in Requests in your inbox.">
        <LinkRow id="message-requests" icon={AtSign} label="Who can message you" value={messageRuleLabel(settings.who_can_message)} onClick={() => go('message-requests')} />
      </SettingsSection>
      <SettingsSection title="Read receipts & typing" footer="If you turn off read receipts or your online status, you won’t see other people’s either.">
        <ToggleRow id="read-receipts" icon={CheckCheck} label="Read receipts" description="Let people know when you’ve seen their messages." checked={settings.read_receipts !== false} onChange={() => void savePrivacy('read_receipts', settings.read_receipts === false)} />
        <ToggleRow id="online-status" icon={Wifi} label="Show when you’re online" description="Your online dot and last active time in chats." checked={settings.show_activity_status !== false} onChange={() => void savePrivacy('show_activity_status', settings.show_activity_status === false)} />
        <ToggleRow id="typing-indicator" icon={Keyboard} label="Typing indicator" description="Show “typing…” to the person you’re chatting with." checked={settings.typing_indicator !== false} onChange={() => void savePrivacy('typing_indicator', settings.typing_indicator === false)} />
      </SettingsSection>
      <SettingsSection title="Chat history">
        <LinkRow id="export-chats" icon={Download} label={busy === 'export' ? 'Preparing your chats…' : 'Export your chats'} description="A JSON file of your direct messages and trip chat messages." disabled={busy === 'export'} onClick={() => void exportChats()} />
        <LinkRow id="clear-local-chats" icon={Eraser} label="Clear hidden and deleted chats" description={deletedCount ? `Brings back ${deletedCount} deleted chat${deletedCount === 1 ? '' : 's'} and messages you removed for yourself on this device.` : 'Brings back chats you deleted and messages you removed for yourself on this device.'} onClick={() => setConfirmClear(true)} />
      </SettingsSection>
      {confirmClear && (
        <ConfirmDialog title="Bring back deleted chats?" confirmLabel="Clear" tone="primary" onConfirm={clearLocalChats} onCancel={() => setConfirmClear(false)}>
          Chats you deleted and messages you removed for yourself show again on this device. Nothing is deleted.
        </ConfirmDialog>
      )}
    </>
  );
}

/* ---------------- Appearance ---------------- */

const ThemePreview = ({ light }) => (
  <span aria-hidden className={`flex h-24 w-full flex-col gap-1.5 overflow-hidden rounded-xl border p-2 ${light ? 'border-black/10 bg-[#FFFFFF]' : 'border-white/10 bg-[#09090B]'}`}>
    <span className={`h-2 w-10 rounded-full ${light ? 'bg-[#0F172A]' : 'bg-[#F3F4F6]'}`} />
    <span className={`flex flex-1 flex-col gap-1 rounded-lg p-1.5 ${light ? 'bg-[#F1F3F5]' : 'bg-[#18181B]'}`}>
      <span className={`h-1.5 w-3/4 rounded-full ${light ? 'bg-[#D4D4D8]' : 'bg-[#3F3F46]'}`} />
      <span className={`h-1.5 w-1/2 rounded-full ${light ? 'bg-[#D4D4D8]' : 'bg-[#3F3F46]'}`} />
    </span>
    <span className="h-2.5 w-full rounded-full bg-[#2563EB]" />
  </span>
);

export function AppearancePage() {
  const theme = useTheme();
  return (
    <>
      <Lead>Choose how Caspian Pal looks on this device. Reels, stories and the photo editor stay dark so photos and videos look their best.</Lead>
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-3 px-4 py-3" data-setting="theme">
        {[['dark', 'Dark mode', Moon], ['light', 'Light mode', Sun]].map(([value, label, Icon]) => {
          const selected = theme === value;
          return (
            <button key={value} type="button" role="radio" aria-checked={selected} onClick={() => setTheme(value)} className={`flex flex-col gap-2.5 rounded-2xl border-2 p-2.5 text-left transition active:scale-[0.98] ${selected ? 'border-[#2563EB]' : 'border-white/[0.1]'}`}>
              <ThemePreview light={value === 'light'} />
              <span className="flex items-center gap-2 px-1 text-sm font-bold text-cp-ink"><Icon size={16} />{label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/* ---------------- Storage and data ---------------- */

const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
// Saved settings and sign-in on this device (localStorage), in bytes.
const localDataSize = () => {
  try {
    let total = 0;
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index) || '';
      total += (key.length + (window.localStorage.getItem(key) || '').length) * 2;
    }
    return total;
  } catch {
    return 0;
  }
};
async function measureStorage() {
  let cacheBytes = 0;
  let cacheCount = 0;
  try {
    const estimate = await navigator.storage?.estimate?.();
    cacheBytes = Number(estimate?.usage) || 0;
  } catch {
    // Not available in this browser.
  }
  try {
    cacheCount = (await window.caches?.keys?.())?.length || 0;
  } catch {
    cacheCount = 0;
  }
  return { cacheBytes, cacheCount, localBytes: localDataSize() };
}
// Temporary files only: stored app code (it downloads again) and the quick-start copy of your profile.
// Sign-in, settings, drafts and your chat choices stay.
async function clearTemporaryCache() {
  try {
    const names = (await window.caches?.keys?.()) || [];
    await Promise.all(names.map((name) => window.caches.delete(name)));
  } catch {
    // Cache Storage unavailable: nothing to clear.
  }
  try {
    window.localStorage.removeItem('caspian.boot-profile');
  } catch {
    // Storage unavailable.
  }
}

export function StoragePage() {
  const { toast } = useSettings();
  const device = useDevicePrefs();
  const [usage, setUsage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const measure = useCallback(async () => setUsage(await measureStorage()), []);
  useEffect(() => {
    const timer = window.setTimeout(() => { void measure(); }, 0);
    return () => window.clearTimeout(timer);
  }, [measure]);
  const clear = async () => {
    setBusy(true);
    const before = usage?.cacheBytes || 0;
    await clearTemporaryCache();
    const after = await measureStorage();
    setUsage(after);
    setBusy(false);
    setConfirming(false);
    toast(`Cleared ${formatBytes(Math.max(0, before - after.cacheBytes))} of cached data. You’re still logged in.`);
  };
  return (
    <>
      <SettingsSection title="Storage on this device">
        <div className="flex items-center gap-4 px-4 py-3" data-setting="cache-size">
          <Database size={21} strokeWidth={1.8} className="shrink-0 text-cp-ink" />
          <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-cp-ink">App cache</span><span className="block text-[13px] text-cp-sub">Temporary files that help the app open faster.</span></span>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-cp-ink" data-cache-size="">{usage ? formatBytes(usage.cacheBytes) : '…'}</span>
        </div>
        <div className="flex items-center gap-4 px-4 py-3">
          <Lock size={21} strokeWidth={1.8} className="shrink-0 text-cp-ink" />
          <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-cp-ink">Sign-in and settings</span><span className="block text-[13px] text-cp-sub">Kept when you clear the cache.</span></span>
          <span className="shrink-0 text-sm tabular-nums text-cp-sub">{usage ? formatBytes(usage.localBytes) : '…'}</span>
        </div>
        <Actions><ActionButton tone="secondary" disabled={busy} onClick={() => setConfirming(true)} data-setting="clear-cache"><Eraser size={16} />Clear cached data</ActionButton></Actions>
      </SettingsSection>
      <SettingsSection title="Data usage" footer="Photos still load as you scroll. Data saver applies on every connection.">
        <ToggleRow id="data-saver" icon={Gauge} label="Data saver" description="Videos on Home don’t play by themselves, and Reels load one at a time instead of preloading the next." checked={device.dataSaver} onChange={() => setDevicePref('dataSaver', !device.dataSaver)} />
      </SettingsSection>
      {confirming && (
        <ConfirmDialog title="Clear cached data?" confirmLabel="Clear cache" tone="primary" busy={busy} onConfirm={() => void clear()} onCancel={() => setConfirming(false)}>
          Temporary files are removed and download again when needed. You stay logged in and your settings are kept.
        </ConfirmDialog>
      )}
    </>
  );
}

/* ---------------- More ---------------- */

export function MorePage() {
  const { go, isAdmin, onOpenAdminReview } = useSettings();
  const theme = useTheme();
  return (
    <>
      <LinkRow id="appearance" icon={Palette} label="Appearance" value={theme === 'light' ? 'Light' : 'Dark'} onClick={() => go('appearance')} />
      <LinkRow id="resources" icon={Info} label="Additional resources" description="Terms, policies, guidelines and support." onClick={() => go('resources')} />
      {isAdmin && (
        <SettingsSection title="Admin">
          <LinkRow id="admin-id-review" icon={ShieldCheck} label="ID review" description="Approve, reject or revoke members' government ID checks." onClick={onOpenAdminReview} />
        </SettingsSection>
      )}
    </>
  );
}

/* ---------------- Additional resources ---------------- */

// Everything here opens inside the app.
export function ResourcesPage() {
  const { onOpenInfoPage, onOpenLegal, onOpenSupport } = useSettings();
  return (
    <>
      <LinkRow id="terms" icon={FileText} label="Terms of Service" onClick={() => onOpenLegal('terms')} chevron />
      <LinkRow id="privacy-policy-resource" icon={Lock} label="Privacy Policy" onClick={() => onOpenLegal('privacy')} chevron />
      <LinkRow id="guidelines" icon={BookOpen} label="Community & travel safety guidelines" onClick={() => onOpenLegal('guidelines')} chevron />
      <LinkRow id="other-legal" icon={FileText} label="Other legal" description="Data retention and open-source notices." onClick={() => onOpenLegal('other')} chevron />
      <LinkRow id="help-centre" icon={LifeBuoy} label="Help Centre" onClick={() => onOpenInfoPage('help')} chevron />
      <LinkRow id="safety-centre" icon={ShieldCheck} label="Safety Centre" onClick={() => onOpenInfoPage('safety')} chevron />
      <LinkRow id="support-feedback" icon={MessageSquareHeart} label="Support and feedback" description="Report a bug, suggest an idea or get trip help." onClick={onOpenSupport} chevron />
      <LinkRow id="contact-support" icon={Headset} label="Contact support" onClick={() => onOpenInfoPage('contact')} chevron />
      <LinkRow id="about" icon={Info} label="About Caspian Pal" onClick={() => onOpenInfoPage('about')} chevron />
    </>
  );
}

const GUIDELINES = [
  ['Be a good travel companion', 'Be honest in your profile and trip plans, show up when you say you will, and split costs the way you agreed.'],
  ['Respect everyone', 'No harassment, threats, hate or unwanted advances, in chats or on trips. Respect people’s boundaries, cultures and beliefs.'],
  ['Be yourself', 'Don’t impersonate anyone, and only post photos and Reels you have the right to share.'],
  ['Meet safely', 'Meet new companions in public first, keep plans in the trip chat, and share your trip with someone you trust.'],
  ['Protect children', 'Caspian Pal is for adults. We never allow content that sexualises or endangers minors.'],
  ['Report what feels wrong', 'Use Report on a profile, post or trip. Reports are private, and our team reviews every one. In danger, call 112.']
];

export function GuidelinesPage() {
  const { onOpenInfoPage, onOpenLegal } = useSettings();
  return (
    <>
      <Lead>Caspian Pal works because travellers trust each other. These guidelines apply to profiles, posts, Reels, chats and trips.</Lead>
      {GUIDELINES.map(([title, text]) => (
        <section key={title} className="px-4 py-2.5">
          <h2 className="text-sm font-bold text-cp-ink">{title}</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-cp-sub">{text}</p>
        </section>
      ))}
      <Note>Breaking these guidelines can get content removed or an account suspended.</Note>
      <div className="pt-1">
        <LinkRow id="guidelines-full" icon={BookOpen} label="Read the full guidelines" onClick={() => onOpenLegal('guidelines')} chevron />
        <LinkRow id="guidelines-safety" icon={ShieldCheck} label="Safety Centre" onClick={() => onOpenInfoPage('safety')} chevron />
      </div>
    </>
  );
}

