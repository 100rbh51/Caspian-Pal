// Settings and privacy: a full-screen stack of pages, like the phone's own settings.
// The first page lists nine areas and has a search box that finds any setting inside them; every
// other page has a back arrow and its title. Account settings save to the profile row
// (profiles.privacy_settings and friends); device choices (theme, sound, data saver) stay on the
// phone. Pages live in ./settings/.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  ArrowLeft, Bell, Compass, Database, Info, KeyRound, Palette, SearchX, ShieldCheck, UserRound
} from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { privacySettingsOf } from './privacyDefaults';
import { userError } from './userMessages';
import { useTheme } from './devicePrefs';
import { SETTINGS_BACK_EVENT, SettingsContext } from './settings/settingsContext';
import { LinkRow, SearchField, SettingsSection } from './settings/settingsKit';
import {
  AccountInfoPage, AccountPage, ArchivePage, ConnectedPage, DeactivatePage, PasswordPage, SecurityPage, SessionsPage,
  VerificationPage
} from './settings/accountPages';
import {
  AudiencePage, CloseFriendsPage, HiddenWordsPage, InteractionsPage, MessageRequestsPage, MuteBlockPage, PrivacyPage,
  ReportsPage, RestrictedPage, SafetyPage, StoryVisibilityPage, TripDmsPage
} from './settings/privacyPages';
import {
  AppearancePage, ChatPage, FavoritesPage, FeedTopicsPage, GuidelinesPage, NotificationsPage, ResourcesPage,
  StoragePage, TripsExplorePage
} from './settings/morePages';

// page: [title, parent page, component]
const PAGES = {
  root: ['Settings and privacy', '', null],
  account: ['Your account', 'root', AccountPage],
  'account-info': ['Account information', 'account', AccountInfoPage],
  password: ['Password and sign-in', 'account', PasswordPage],
  archive: ['Download your data', 'account', ArchivePage],
  deactivate: ['Deactivate or delete', 'account', DeactivatePage],
  security: ['Security and access', 'root', SecurityPage],
  verification: ['Security', 'security', VerificationPage],
  sessions: ['Apps and sessions', 'security', SessionsPage],
  connected: ['Connected accounts', 'security', ConnectedPage],
  privacy: ['Privacy and safety', 'root', PrivacyPage],
  audience: ['Audience and visibility', 'privacy', AudiencePage],
  'close-friends': ['Close Friends', 'audience', CloseFriendsPage],
  'story-visibility': ['Hide your story from', 'audience', StoryVisibilityPage],
  interactions: ['Interactions', 'privacy', InteractionsPage],
  'hidden-words': ['Hidden words', 'interactions', HiddenWordsPage],
  restricted: ['Restricted accounts', 'interactions', RestrictedPage],
  'trip-dms': ['Trip requests and DMs', 'privacy', TripDmsPage],
  'mute-block': ['Mute and block', 'privacy', MuteBlockPage],
  safety: ['Emergency & trip safety', 'privacy', SafetyPage],
  reports: ['Report history', 'privacy', ReportsPage],
  notifications: ['Notifications', 'root', NotificationsPage],
  trips: ['Trips and Explore', 'root', TripsExplorePage],
  'feed-topics': ['Feed topics', 'trips', FeedTopicsPage],
  favorites: ['Favorites', 'trips', FavoritesPage],
  chat: ['Chat and messages', 'root', ChatPage],
  'message-requests': ['Message controls', 'chat', MessageRequestsPage],
  appearance: ['Appearance', 'root', AppearancePage],
  storage: ['Storage and data', 'root', StoragePage],
  resources: ['Additional resources', 'root', ResourcesPage],
  guidelines: ['Community & travel safety guidelines', 'resources', GuidelinesPage]
};
const pathTo = (page) => {
  const path = [];
  for (let current = PAGES[page] ? page : 'root'; current; current = PAGES[current][1]) path.unshift(current);
  return path;
};

const AREAS = [
  ['account', UserRound, 'See information about your account, download your data or deactivate it.'],
  ['security', KeyRound, 'Manage your account’s security and where you’re signed in.'],
  ['privacy', ShieldCheck, 'Who can see you and reach you, mute and block, and trip safety.'],
  ['notifications', Bell, 'Choose the notifications you get about trips, messages and activity.'],
  ['trips', Compass, 'Travel preferences, new trip defaults and your Home feed.'],
  ['chat', MessagesIcon, 'Message sound, who can message you, read receipts and chat history.'],
  ['appearance', Palette, 'Dark mode or Light mode.'],
  ['storage', Database, 'See and clear the app cache, and save mobile data.'],
  ['resources', Info, 'Terms, policies, guidelines and support.']
];
// The first page groups the areas so it scans at a glance.
const AREA_GROUPS = [
  ['Account', ['account', 'security']],
  ['Privacy and contact', ['privacy', 'notifications', 'chat']],
  ['App preferences', ['trips', 'appearance', 'storage']],
  ['Support', ['resources']]
];

// Every setting search can find: [label, page, row id on that page, extra words].
const SEARCH_ENTRIES = [
  ['Account information', 'account-info', '', 'username email verified badge join date name bio profile'],
  ['Edit name, username and bio', 'account-info', 'edit-account', 'display name username handle bio'],
  ['Email address', 'account-info', 'account-email', 'email mail'],
  ['Password and sign-in', 'password', '', 'password change add reset forgot google security'],
  ['Password reset link', 'password', 'reset-link', 'forgot password email'],
  ['Download your data', 'archive', '', 'export data backup json download copy archive'],
  ['Archive', 'account', 'content-archive', 'archived posts expired stories'],
  ['Your activity', 'account', 'your-activity', 'screen time likes comments history'],
  ['Deactivate or delete', 'deactivate', '', 'deactivate delete account close remove leave break'],
  ['Security', 'verification', '', 'verification verified badge blue tick password protection'],
  ['Verify your government ID', 'verification', 'request-verification', 'verified badge blue tick get verified aadhaar pan passport driving licence voter id kyc'],
  ['ID review', 'verification', 'admin-id-review', 'admin review verification approve reject revoke'],
  ['Apps and sessions', 'sessions', '', 'devices logged in phone browser session'],
  ['Sign out of all other sessions', 'sessions', 'sign-out-others', 'log out other devices'],
  ['Connected accounts', 'connected', '', 'google email sign in login provider linked'],
  ['Audience and visibility', 'audience', '', 'private public who can see'],
  ['Private profile', 'audience', 'private-profile', 'private account public lock'],
  ['Hide online and activity status', 'audience', 'hide-activity', 'online last seen active status'],
  ['Private trips', 'audience', 'private-trips', 'trip count companion rating'],
  ['Hide like and view counts', 'audience', 'hide-counts', 'likes views totals'],
  ['Suggest my account to others', 'audience', 'suggestions', 'discover recommendations search suggestions'],
  ['Close Friends', 'close-friends', '', 'stories close friends list'],
  ['Hide your story from', 'story-visibility', '', 'story visibility stories hide'],
  ['Trip requests and DMs', 'trip-dms', '', 'join requests direct messages'],
  ['Who can request to join my trips', 'trip-dms', 'verified-trip-requests', 'verified government id join trip requests'],
  ['Who can message you', 'message-requests', 'who-can-message', 'message requests controls dm everyone companions followers no one'],
  ['Interactions', 'interactions', '', 'comments tags mentions sharing'],
  ['Who can comment', 'interactions', 'who-can-comment', 'comments'],
  ['Tags and mentions', 'interactions', 'tagging', 'tag mention'],
  ['Sharing and reuse', 'interactions', 'allow-remix', 'remix reshare downloads'],
  ['Limit interactions', 'interactions', 'limit-interactions', 'limit trolls'],
  ['Hidden words', 'hidden-words', '', 'filter words abuse spam'],
  ['Restricted accounts', 'restricted', '', 'restrict'],
  ['Mute and block', 'mute-block', '', 'blocked muted unblock unmute'],
  ['Blocked accounts', 'mute-block', 'blocked-accounts', 'block unblock blocked users'],
  ['Muted conversations', 'mute-block', 'muted-chats', 'muted chats unmute'],
  ['Muted accounts', 'mute-block', 'muted-accounts', 'mute posts feed'],
  ['Emergency & trip safety', 'safety', '', 'emergency sos 112 safety'],
  ['Emergency contact', 'safety', 'emergency-contact', 'phone family sos trusted contact'],
  ['Safety check-in', 'safety', 'safety-checkin', 'check in daily trip safety'],
  ['Location sharing', 'safety', 'location-sharing', 'location gps live'],
  ['Report history', 'reports', '', 'reports reported'],
  ['Privacy Policy', 'privacy', 'privacy-policy', 'policy data'],
  ['Contact us', 'privacy', 'contact-us', 'support help'],
  ['Pause all notifications', 'notifications', 'pause-all', 'mute pause stop'],
  ['Only from verified travellers', 'notifications', 'only-verified', 'notification filter verified'],
  ['Mute people you don’t follow', 'notifications', 'only-following', 'notification filter non followers strangers'],
  ['Direct message notifications', 'notifications', 'notify-messages', 'dm messages'],
  ['Trip join request notifications', 'notifications', 'notify-trip-requests', 'join requests'],
  ['Trip update notifications', 'notifications', 'notify-trip-updates', 'journey stage'],
  ['Likes & comments notifications', 'notifications', 'notify-likes', 'likes comments'],
  ['New follower notifications', 'notifications', 'notify-followers', 'followers follow'],
  ['Daily time reminder', 'notifications', 'daily-reminder', 'screen time usage limit'],
  ['Travel preferences', 'trips', 'travel-preferences', 'budget pace interests regions'],
  ['Who can join new trips', 'trips', 'default-gender', 'girls only boys only gender default'],
  ['Extra trusted travellers only for new trips', 'trips', 'default-trusted', 'default trusted completed trips'],
  ['Feed topics', 'feed-topics', '', 'home recommendations interests'],
  ['Favorites', 'favorites', '', 'favourite people feed'],
  ['Message sound', 'chat', 'message-sound', 'sound tone ring'],
  ['In-app banners', 'chat', 'message-banners', 'banner popup alert'],
  ['Read receipts', 'chat', 'read-receipts', 'seen ticks'],
  ['Show when you’re online', 'chat', 'online-status', 'online active last seen'],
  ['Typing indicator', 'chat', 'typing-indicator', 'typing'],
  ['Export your chats', 'chat', 'export-chats', 'chat backup download messages'],
  ['Clear hidden and deleted chats', 'chat', 'clear-local-chats', 'restore deleted chats hidden messages'],
  ['Dark mode', 'appearance', 'theme', 'theme dark night black'],
  ['Light mode', 'appearance', 'theme', 'theme light day white'],
  ['Clear cached data', 'storage', 'clear-cache', 'cache storage space free up'],
  ['Data saver', 'storage', 'data-saver', 'mobile data reels autoplay video'],
  ['Terms of Service', 'resources', 'terms', 'terms rules'],
  ['Community & travel safety guidelines', 'guidelines', '', 'rules community guidelines'],
  ['Help centre', 'resources', 'help-centre', 'faq help'],
  ['Support and feedback', 'resources', 'support-feedback', 'support feedback report a bug problem crash broken suggestion idea'],
  ['Contact support', 'resources', 'contact-support', 'support chat call'],
  ['About Caspian Pal', 'resources', 'about', 'about version']
];
const SEARCH_INDEX = [
  ...AREAS.map(([page, , description]) => [PAGES[page][0], page, '', description]),
  ...SEARCH_ENTRIES
].map(([label, page, rowId, words]) => {
  const trail = pathTo(page).slice(1).map((id) => PAGES[id][0]);
  // A page's own entry shows where the page is; anything on a page shows the page too.
  const isPage = !rowId && label === PAGES[page][0];
  return {
    key: `${page}:${rowId}:${label}`,
    label,
    page,
    rowId,
    trail: (isPage ? trail.slice(0, -1) : trail).join(' › '),
    haystack: `${label} ${words} ${trail.join(' ')}`.toLowerCase(),
    // Only admins have the ID review queue.
    adminOnly: rowId === 'admin-id-review'
  };
});
const searchSettings = (query, isAdmin = false) => {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const label = query.trim().toLowerCase();
  return SEARCH_INDEX
    .filter((entry) => (isAdmin || !entry.adminOnly) && terms.every((term) => entry.haystack.includes(term)))
    .map((entry) => {
      const name = entry.label.toLowerCase();
      return { entry, score: name.startsWith(label) ? 0 : name.includes(label) ? 1 : 2 };
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, 40)
    .map(({ entry }) => entry);
};

// package.json's version, put in by vite.config.js at build time.
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';

export default function SettingsScreen({
  supabase, currentUser, profile: initialProfile = null, initialPage = '', chatInbox = null,
  // flat: open on initialPage alone, so Back closes Settings instead of stepping up to its parents.
  flat = false,
  // covered: an info page or sheet opened from here sits on top. Back is left to it (it has its own
  // back layer) unless onUncover is given, which then runs instead.
  covered = false, onUncover = null, onClose, onToast, onProfileUpdated, onIdentityUpdated, onSafetyChanged, onSocialChanged, onChatDataCleared,
  onOpenInfoPage, onOpenPreferences, onOpenProfilePanel, onLogout,
  // Terms of Service and Privacy Policy open in the app's reader, on top of Settings.
  onOpenLegal = null,
  // Support and feedback opens on top of Settings.
  onOpenSupport = null,
  // Government ID checks: admins review them; onVerified tells the app the member is verified.
  isAdmin = false, onOpenAdminReview = null, onVerified = null
}) {
  const userId = currentUser?.id || '';
  const theme = useTheme();
  const [stack, setStack] = useState(() => (flat && PAGES[initialPage] ? [initialPage] : pathTo(initialPage || 'root')));
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState('');
  const [profile, setProfile] = useState(initialProfile);
  const [authUser, setAuthUser] = useState(null);
  const profileRef = useRef(initialProfile);
  const pendingRef = useRef(0);
  const queueRef = useRef(Promise.resolve(true));
  const scrollRef = useRef(null);
  const top = stack[stack.length - 1];

  const commitProfile = useCallback((row) => {
    profileRef.current = row;
    setProfile(row);
  }, []);

  const toast = useCallback((text, type = 'ok') => onToast?.(text, type), [onToast]);

  // The freshest copy of the profile row and the signed-in account.
  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    void supabase.from('profiles').select('*').eq('id', userId).maybeSingle().then(({ data }) => {
      if (!active || !data || pendingRef.current) return;
      commitProfile(data);
    });
    void supabase.auth.getUser().then(({ data }) => { if (active) setAuthUser(data?.user || null); });
    return () => { active = false; };
  }, [commitProfile, supabase, userId]);

  // Changes show at once and save in order, one at a time, each sending the latest value of the
  // fields it changed; a failure puts those fields back and says so.
  const saveProfile = useCallback((patch, { ok = '', fail = 'Could not save this setting.', explain = null } = {}) => {
    if (!userId) return Promise.resolve(false);
    const fields = Object.keys(patch);
    const before = Object.fromEntries(fields.map((field) => [field, profileRef.current?.[field]]));
    commitProfile({ ...(profileRef.current || { id: userId }), ...patch });
    pendingRef.current += 1;
    const run = async () => {
      const latest = profileRef.current || {};
      const body = Object.fromEntries(fields.map((field) => [field, latest[field] ?? null]));
      const { data, error } = await supabase.from('profiles').update(body).eq('id', userId).select('*').single();
      pendingRef.current -= 1;
      if (error) {
        commitProfile({ ...(profileRef.current || {}), ...before });
        toast(explain?.(error) || userError(fail, error), 'error');
        return false;
      }
      if (!pendingRef.current) commitProfile(data);
      onProfileUpdated?.(data);
      if (ok) toast(ok);
      return true;
    };
    const result = queueRef.current.then(run, run);
    queueRef.current = result.catch(() => false);
    return result;
  }, [commitProfile, onProfileUpdated, supabase, toast, userId]);

  const savePrivacy = useCallback((keyOrPatch, value, options) => {
    const patch = typeof keyOrPatch === 'string' ? { [keyOrPatch]: value } : keyOrPatch;
    return saveProfile({ privacy_settings: { ...(profileRef.current?.privacy_settings || {}), ...patch } }, options);
  }, [saveProfile]);

  const saveNotifications = useCallback((patch, options) => {
    const saved = profileRef.current?.privacy_settings || {};
    return saveProfile({ privacy_settings: { ...saved, notifications: { ...(saved.notifications || {}), ...patch } } }, options);
  }, [saveProfile]);

  const setProfileRow = useCallback((row) => {
    if (!row) return;
    commitProfile(row);
    onProfileUpdated?.(row);
  }, [commitProfile, onProfileUpdated]);

  const go = useCallback((page) => {
    if (!PAGES[page]) return;
    setHighlight('');
    setStack((current) => (current[current.length - 1] === page ? current : [...current, page]));
  }, []);
  const back = useCallback(() => {
    setHighlight('');
    if (stack.length <= 1) onClose();
    else setStack((current) => current.slice(0, -1));
  }, [onClose, stack.length]);
  const openResult = (entry) => {
    setStack(pathTo(entry.page));
    setHighlight(entry.rowId);
  };

  // Android back and Escape: close what is on top (an info page or sheet opened from here, then a
  // confirmation), otherwise step back one page.
  const backRef = useRef(back);
  const coverRef = useRef({ covered, onUncover });
  useLayoutEffect(() => {
    backRef.current = back;
    coverRef.current = { covered, onUncover };
  }, [back, covered, onUncover]);
  useEffect(() => {
    const goBack = () => {
      if (coverRef.current.covered) {
        coverRef.current.onUncover?.();
        return;
      }
      const event = new Event(SETTINGS_BACK_EVENT, { cancelable: true });
      window.dispatchEvent(event);
      if (!event.defaultPrevented) backRef.current();
    };
    const onKey = (event) => { if (event.key === 'Escape') goBack(); };
    window.addEventListener('keydown', onKey);
    if (!Capacitor.isNativePlatform()) return () => window.removeEventListener('keydown', onKey);
    const listener = CapApp.addListener('backButton', goBack);
    return () => {
      window.removeEventListener('keydown', onKey);
      void listener.then((handle) => handle.remove());
    };
  }, []);

  // A search result lights up its row for a moment.
  useEffect(() => {
    if (!highlight) return undefined;
    const frame = window.requestAnimationFrame(() => {
      scrollRef.current?.querySelector(`[data-setting="${highlight}"]`)?.scrollIntoView({ block: 'center' });
    });
    const timer = window.setTimeout(() => setHighlight(''), 1800);
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [highlight, top]);

  const settings = useMemo(() => privacySettingsOf(profile), [profile]);
  const context = useMemo(() => ({
    supabase, currentUser, userId, profile, settings, authUser, highlight, chatInbox,
    saveProfile, savePrivacy, saveNotifications, setProfileRow, toast, go, back,
    onIdentityUpdated: onIdentityUpdated || (() => {}),
    onSafetyChanged: onSafetyChanged || (() => {}),
    onSocialChanged: onSocialChanged || (() => {}),
    onChatDataCleared: onChatDataCleared || (() => {}),
    onOpenInfoPage: onOpenInfoPage || (() => {}),
    onOpenLegal: onOpenLegal || (() => {}),
    onOpenSupport: onOpenSupport || (() => {}),
    onOpenPreferences: onOpenPreferences || (() => {}),
    onOpenProfilePanel: onOpenProfilePanel || (() => {}),
    onLogout: onLogout || (() => {}),
    isAdmin: Boolean(isAdmin),
    onOpenAdminReview: onOpenAdminReview || (() => {}),
    onVerified: onVerified || (() => {})
  }), [
    authUser, back, chatInbox, currentUser, go, highlight, isAdmin, onChatDataCleared, onIdentityUpdated, onLogout, onOpenAdminReview, onOpenInfoPage, onOpenLegal, onOpenSupport,
    onOpenPreferences, onOpenProfilePanel, onSafetyChanged, onSocialChanged, profile, saveNotifications, savePrivacy,
    onVerified, saveProfile, setProfileRow, settings, supabase, toast, userId
  ]);

  const [title, , Page] = PAGES[top];
  const atRoot = top === 'root';
  const results = atRoot ? searchSettings(query, isAdmin) : [];
  const searching = atRoot && query.trim().length > 0;
  const username = profile?.username || currentUser?.username || '';
  // Where each area stands, shown as a pill on the first page.
  const areaStatus = {
    security: profile ? (profile.is_verified ? { text: 'ID verified', tone: 'good' } : { text: 'Not verified', tone: 'neutral' }) : null,
    privacy: profile ? (profile.is_private ? { text: 'Private', tone: 'accent' } : { text: 'Public', tone: 'neutral' }) : null,
    notifications: settings.notifications?.paused ? { text: 'Paused', tone: 'neutral' } : { text: 'On', tone: 'good' }
  };

  return (
    <SettingsContext.Provider value={context}>
      <div role="dialog" aria-modal="true" aria-label="Settings and privacy" data-settings-screen="" data-settings-page={top} className="absolute inset-0 z-[87] flex flex-col bg-cp-bg text-cp-ink">
        <header className="safe-top-header shrink-0 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 px-2 pb-2">
            <button type="button" aria-label={atRoot ? 'Close settings' : 'Back'} onClick={back} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-cp-ink transition hover:bg-white/[0.06] active:scale-90 active:bg-white/[0.1] cp-hit">
              <ArrowLeft size={22} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[18px] font-bold leading-tight">{title}</h1>
              {atRoot && username && <p className="truncate text-xs text-cp-sub">{username}</p>}
            </div>
          </div>
          {atRoot && (
            <div className="px-4 pb-3">
              <SearchField value={query} onChange={setQuery} placeholder="Search settings" />
            </div>
          )}
        </header>

        <div ref={scrollRef} key={top} className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto pb-[calc(2rem+var(--cp-safe-bottom))] cp-slide-in" data-settings-body="">
          {searching && (
            results.length ? (
              <ul aria-label="Search results" className="py-1">
                {results.map((entry) => (
                  <li key={entry.key}>
                    <button type="button" onClick={() => openResult(entry)} data-search-result={entry.label} className="flex w-full flex-col px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.06]">
                      <span className="text-[15px] font-medium text-cp-ink">{entry.label}</span>
                      {entry.trail && <span className="mt-0.5 text-[13px] text-cp-sub">{entry.trail}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center px-8 py-16 text-center" data-search-empty="">
                <SearchX size={30} className="text-cp-faint" />
                <p className="mt-3 text-base font-bold text-cp-ink">No results for “{query.trim()}”</p>
                <p className="mt-1 text-sm text-cp-sub">Try another word, like privacy, password or dark mode.</p>
              </div>
            )
          )}
          {atRoot && !searching && (
            <>
              <nav aria-label="Settings" className="pb-1">
                {AREA_GROUPS.map(([groupTitle, pages]) => (
                  <SettingsSection key={groupTitle} title={groupTitle}>
                    {AREAS.filter(([page]) => pages.includes(page)).map(([page, Icon, description]) => (
                      <LinkRow
                        key={page}
                        id={page}
                        icon={Icon}
                        label={PAGES[page][0]}
                        description={description}
                        value={page === 'account' && username ? username : page === 'appearance' ? (theme === 'light' ? 'Light' : 'Dark') : ''}
                        status={areaStatus[page] || null}
                        onClick={() => go(page)}
                      />
                    ))}
                  </SettingsSection>
                ))}
              </nav>
              <p className="px-4 pb-2 pt-6 text-center text-xs text-cp-faint" data-app-version="">Caspian Pal · v{APP_VERSION}</p>
            </>
          )}
          {!atRoot && Page && <Page />}
        </div>
      </div>
    </SettingsContext.Provider>
  );
}
