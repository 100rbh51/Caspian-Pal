// Privacy and safety: who sees you and reaches you, mute and block, and emergency safety.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AtSign, Ban, Eye, EyeOff, Flag, Headset, Heart, Lock, Luggage, MapPin, MessageCircle, MessageSquareOff,
  Phone, Repeat2, ShieldAlert, ShieldCheck, Siren, Star, UserRoundX, Users
} from 'lucide-react';
import { ui } from '../travelTheme';
import { StatusPill } from '../travelUi';
import { isMissingSchemaError } from '../tripUtils';
import { userError } from '../userMessages';
import { PHONE_PATTERN, cleanPhone, fetchSafetySettings, saveSafetySettings } from '../safetyApi';
import { setAccountBlocked } from '../blockActions';
import { FEATURES } from '../featureFlags';
import { PRIVACY_POLICY_URL } from '../privacyDefaults';
import {
  ActionButton, Actions, AddPeople, ChoiceList, Empty, Field, Lead, LinkRow, LoadState, PersonCheckRow, PersonRow,
  SearchField, SettingsSection, ToggleRow
} from './settingsKit';
import { formatDateTime, messageOptionsFor, personName, useSettings } from './settingsContext';
import { useFollowers, usePeople } from './settingsHooks';

const matches = (person, query) => {
  const term = query.trim().toLowerCase().replace(/^@/, '');
  return !term || `${person.username || ''} ${person.full_name || ''}`.toLowerCase().includes(term);
};

// Interaction limits switch themselves off after 24 hours.
const limitActive = (settings) => Boolean(settings.limit_interactions)
  && (!settings.limit_interactions_until || Date.parse(settings.limit_interactions_until) > Date.now());
const limitUntil = () => new Date(Date.now() + 86_400_000).toISOString();

/* ---------------- Privacy and safety ---------------- */

export function PrivacyPage() {
  const { go, onOpenInfoPage } = useSettings();
  return (
    <>
      <Lead>Manage what you share and see, who can reach you, and how to stay safe on trips.</Lead>
      <SettingsSection title="Your Caspian Pal activity">
        <LinkRow id="audience" icon={Users} label="Audience and visibility" description="Private profile, online status and who sees your stories." onClick={() => go('audience')} />
        <LinkRow id="trip-dms" icon={Luggage} label="Trip requests and DMs" description="Who can ask to join your trips and who can message you." onClick={() => go('trip-dms')} />
        <LinkRow id="interactions" icon={MessageCircle} label="Interactions" description="Comments, tags, sharing, hidden words and limits." onClick={() => go('interactions')} />
        <LinkRow id="mute-block" icon={Ban} label="Mute and block" description="Manage the accounts and chats you’ve blocked or muted." onClick={() => go('mute-block')} />
      </SettingsSection>
      <SettingsSection title="Safety">
        <LinkRow id="safety" icon={Siren} label="Emergency & trip safety" description="Your emergency contact, safety check-in and location." onClick={() => go('safety')} />
        <LinkRow id="reports" icon={Flag} label="Report history" description="Reports you’ve sent and their status." onClick={() => go('reports')} />
      </SettingsSection>
      <SettingsSection title="Learn more">
        <LinkRow id="privacy-policy" icon={Lock} label="Privacy Policy" description="How Caspian Pal collects and protects your data." href={PRIVACY_POLICY_URL} />
        <LinkRow id="contact-us" icon={Headset} label="Contact us" description="Talk to the team about a safety or privacy concern." onClick={() => onOpenInfoPage('contact', 'Safety concern')} />
      </SettingsSection>
    </>
  );
}

export function AudiencePage() {
  const { profile, settings, saveProfile, savePrivacy, go } = useSettings();
  const closeFriends = profile?.close_friends?.length || 0;
  const hiddenFrom = settings.hide_story_from?.length || 0;
  return (
    <>
      <Lead>Choose who can see your profile and activity.</Lead>
      <ToggleRow
        id="private-profile"
        icon={Lock}
        label="Private profile"
        description="Only followers you approve can see your posts, Reels and stories."
        checked={Boolean(profile?.is_private)}
        onChange={() => void saveProfile({ is_private: !profile?.is_private })}
      />
      <ToggleRow
        id="hide-activity"
        icon={EyeOff}
        label="Hide online and activity status"
        description="People you chat with won’t see when you’re online or were last active, and you won’t see theirs."
        checked={settings.show_activity_status === false}
        onChange={() => void savePrivacy('show_activity_status', settings.show_activity_status === false)}
      />
      <ToggleRow id="private-trips" icon={Luggage} label="Private trips" description="Hide your trip count and companion rating from other travellers." checked={Boolean(settings.trips_private)} onChange={() => void savePrivacy('trips_private', !settings.trips_private)} />
      <ToggleRow id="hide-counts" icon={Eye} label="Hide like and view counts" description="Hide the totals on your own posts and Reels." checked={Boolean(settings.hide_like_counts)} onChange={() => void savePrivacy('hide_like_counts', !settings.hide_like_counts)} />
      <ToggleRow id="suggestions" icon={Users} label="Suggest my account to others" description="Let your profile appear in search suggestions and recommendations." checked={settings.account_suggestions !== false} onChange={() => void savePrivacy('account_suggestions', settings.account_suggestions === false)} />
      <SettingsSection title="Stories">
        <LinkRow id="close-friends" icon={Star} label="Close Friends" description="Who sees stories you share to Close Friends." value={closeFriends ? `${closeFriends}` : 'None'} onClick={() => go('close-friends')} />
        <LinkRow id="story-visibility" icon={EyeOff} label="Hide your story from" description="Followers who won’t see your stories." value={hiddenFrom ? `${hiddenFrom}` : 'No one'} onClick={() => go('story-visibility')} />
      </SettingsSection>
    </>
  );
}

function FollowerPicker({ selectedIds, onToggle, busyId, intro, emptyText }) {
  const followers = useFollowers();
  const [query, setQuery] = useState('');
  const selected = new Set(selectedIds);
  const rows = followers.rows
    .filter((person) => matches(person, query))
    .sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)) || personName(a).localeCompare(personName(b)));
  return (
    <>
      <Lead>{intro}</Lead>
      <div className="px-4 pb-2"><SearchField value={query} onChange={setQuery} placeholder="Search followers" /></div>
      <LoadState state={followers.status === 'ready' ? '' : followers.status} what="your followers" onRetry={() => void followers.reload()} />
      {followers.status === 'ready' && (rows.length
        ? rows.map((person) => <PersonCheckRow key={person.id} person={person} checked={selected.has(person.id)} disabled={busyId === person.id} onToggle={() => onToggle(person)} />)
        : <Empty>{followers.rows.length ? 'No followers match your search.' : emptyText}</Empty>)}
    </>
  );
}

export function CloseFriendsPage() {
  const { supabase, userId, profile, saveProfile, toast } = useSettings();
  const [busyId, setBusyId] = useState('');
  const toggle = async (person) => {
    if (busyId) return;
    const current = profile?.close_friends || [];
    const adding = !current.includes(person.id);
    setBusyId(person.id);
    const saved = await saveProfile({ close_friends: adding ? [...current, person.id] : current.filter((id) => id !== person.id) }, { fail: 'Could not update Close Friends.' });
    if (saved) {
      const { error } = adding
        ? await supabase.from('close_friends').upsert({ user_id: userId, close_friend_id: person.id }, { onConflict: 'user_id,close_friend_id' })
        : await supabase.from('close_friends').delete().eq('user_id', userId).eq('close_friend_id', person.id);
      if (error && !isMissingSchemaError(error)) {
        await saveProfile({ close_friends: current });
        toast(userError('Could not update Close Friends.', error), 'error');
      }
    }
    setBusyId('');
  };
  return (
    <FollowerPicker
      selectedIds={profile?.close_friends || []}
      busyId={busyId}
      onToggle={(person) => void toggle(person)}
      intro="Only people on this list see stories you share to Close Friends. Nobody is told when you add or remove them."
      emptyText="Only followers can be added to Close Friends."
    />
  );
}

export function StoryVisibilityPage() {
  const { settings, savePrivacy } = useSettings();
  const hidden = settings.hide_story_from || [];
  return (
    <FollowerPicker
      selectedIds={hidden}
      onToggle={(person) => void savePrivacy('hide_story_from', hidden.includes(person.id) ? hidden.filter((id) => id !== person.id) : [...hidden, person.id])}
      intro="Followers you select won’t see your stories. They aren’t told."
      emptyText="No followers yet."
    />
  );
}

export function InteractionsPage() {
  const { profile, settings, savePrivacy, go } = useSettings();
  const limited = limitActive(settings);
  return (
    <>
      <SettingsSection title="Comments">
        <ChoiceList
          id="who-can-comment"
          label="Who can comment on your posts and Reels"
          value={settings.who_can_comment || 'everyone'}
          onChange={(value) => void savePrivacy('who_can_comment', value)}
          options={[['everyone', 'Everyone'], ['people_you_follow', 'People you follow'], ['your_followers', 'Your followers']]}
        />
      </SettingsSection>
      <SettingsSection title="Tags and mentions">
        <ChoiceList
          id="tagging"
          label="Who can tag and mention you"
          value={settings.tagging || 'everyone'}
          onChange={(value) => void savePrivacy('tagging', value)}
          options={[['everyone', 'Everyone'], ['people_you_follow', 'People you follow'], ['no_one', 'No one']]}
        />
        <ToggleRow id="manual-tags" icon={AtSign} label="Approve tags first" description="Review tags before they show on your profile." checked={Boolean(settings.manual_tag_approval)} onChange={() => void savePrivacy('manual_tag_approval', !settings.manual_tag_approval)} />
      </SettingsSection>
      <SettingsSection title="Sharing and reuse">
        <ToggleRow id="allow-remix" icon={Repeat2} label="Allow Reels remix" checked={settings.allow_remix !== false} onChange={() => void savePrivacy('allow_remix', settings.allow_remix === false)} />
        <ToggleRow id="allow-story-sharing" icon={Repeat2} label="Allow story resharing" checked={settings.allow_story_sharing !== false} onChange={() => void savePrivacy('allow_story_sharing', settings.allow_story_sharing === false)} />
        <ToggleRow id="allow-downloads" icon={Repeat2} label="Allow downloads" description="Let people save your Reels and photos." checked={settings.allow_downloads !== false} onChange={() => void savePrivacy('allow_downloads', settings.allow_downloads === false)} />
        <ToggleRow id="activity-feed" icon={Heart} label="Share likes and comments as activity" description="Your likes and comments can notify the people they’re for." checked={settings.activity_feed !== false} onChange={() => void savePrivacy('activity_feed', settings.activity_feed === false)} />
      </SettingsSection>
      <SettingsSection title="Limits">
        <ToggleRow
          id="limit-interactions"
          icon={ShieldAlert}
          label="Limit interactions"
          description="For 24 hours, only people who followed you a while ago can comment or start a chat."
          checked={limited}
          onChange={() => void savePrivacy({ limit_interactions: !limited, limit_interactions_until: limited ? null : limitUntil() })}
        />
        {limited && (
          <ChoiceList
            id="limit-days"
            label="Count recent followers from"
            value={Number(settings.limit_interactions_days) || 7}
            onChange={(value) => void savePrivacy('limit_interactions_days', value)}
            options={[[1, 'Followed in the last day'], [7, 'Followed in the last 7 days'], [30, 'Followed in the last 30 days']]}
          />
        )}
        <LinkRow id="hidden-words" icon={MessageSquareOff} label="Hidden words" description="Hide comments and message requests with these words." value={profile?.hidden_words?.length ? `${profile.hidden_words.length}` : 'Off'} onClick={() => go('hidden-words')} />
        <LinkRow id="restricted" icon={UserRoundX} label="Restricted accounts" description="Their comments are only visible to them." value={profile?.restricted_users?.length ? `${profile.restricted_users.length}` : ''} onClick={() => go('restricted')} />
      </SettingsSection>
    </>
  );
}

export function HiddenWordsPage() {
  const { profile, saveProfile } = useSettings();
  const [draft, setDraft] = useState(() => (profile?.hidden_words || []).join('\n'));
  const [busy, setBusy] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    const words = [...new Set(draft.split(/[\n,]/).map((word) => word.trim().toLowerCase()).filter(Boolean))].slice(0, 100);
    await saveProfile({ hidden_words: words }, { ok: words.length ? 'Hidden words saved.' : 'Hidden words cleared.', fail: 'Could not save hidden words.' });
    setBusy(false);
  };
  return (
    <form onSubmit={save}>
      <Lead>Comments with these words are hidden from others, and matching message requests stay out of your Requests.</Lead>
      <Field label="Words and phrases" hint="One per line or separated by commas. Up to 100.">
        <textarea rows={7} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={'spam\nfree followers'} className={ui.textarea} data-setting="hidden-words-input" />
      </Field>
      <Actions><ActionButton type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save hidden words'}</ActionButton></Actions>
    </form>
  );
}

/** A list of accounts kept on your profile (restricted, muted…), with remove and add. */
function ProfileListPage({ field, intro, removeLabel, addLabel, emptyText, okAdded, okRemoved }) {
  const { profile, saveProfile } = useSettings();
  const ids = useMemo(() => (Array.isArray(profile?.[field]) ? profile[field] : []), [field, profile]);
  const people = usePeople(ids);
  const [busyId, setBusyId] = useState('');
  const change = async (person, adding) => {
    setBusyId(person.id);
    const latest = Array.isArray(profile?.[field]) ? profile[field] : [];
    await saveProfile({ [field]: adding ? [...new Set([...latest, person.id])] : latest.filter((id) => id !== person.id) }, { ok: adding ? okAdded(person) : okRemoved(person) });
    setBusyId('');
  };
  return (
    <>
      <Lead>{intro}</Lead>
      {addLabel && <AddPeople excludeIds={ids} actionLabel={addLabel} busyId={busyId} onAdd={(person) => void change(person, true)} />}
      <SettingsSection title={ids.length ? `${ids.length} account${ids.length === 1 ? '' : 's'}` : ''}>
        <LoadState state={people.status === 'ready' ? '' : people.status} what="these accounts" onRetry={() => {}} />
        {people.status === 'ready' && (people.rows.length
          ? people.rows.map((person) => <PersonRow key={person.id} person={person} actionLabel={removeLabel} busy={busyId === person.id} onAction={() => void change(person, false)} />)
          : <Empty>{emptyText}</Empty>)}
      </SettingsSection>
    </>
  );
}

export function RestrictedPage() {
  return (
    <ProfileListPage
      field="restricted_users"
      intro="Restricted people can still see your posts, but their new comments are only visible to them and their messages go to Requests."
      removeLabel="Unrestrict"
      addLabel="Restrict"
      emptyText="You haven’t restricted anyone."
      okAdded={(person) => `@${person.username || 'account'} restricted.`}
      okRemoved={(person) => `@${person.username || 'account'} unrestricted.`}
    />
  );
}

/* ---------------- Trip requests and DMs ---------------- */

export function MessageRequestChoices() {
  const { settings, savePrivacy } = useSettings();
  const value = settings.who_can_message || 'everyone';
  return (
    <ChoiceList
      id="who-can-message"
      label="Who can message you"
      value={value}
      onChange={(next) => void savePrivacy('who_can_message', next)}
      options={messageOptionsFor(value)}
    />
  );
}

export function TripDmsPage() {
  const { settings, savePrivacy } = useSettings();
  const verifiedOnly = settings.trip_requests_from === 'verified';
  return (
    <>
      <SettingsSection title="Trip join requests">
        <ToggleRow
          id="verified-trip-requests"
          icon={ShieldCheck}
          label="Only verified travellers can request to join my trips"
          description="Others see that your trips are for verified travellers and can request verification first."
          checked={verifiedOnly}
          onChange={() => void savePrivacy('trip_requests_from', verifiedOnly ? 'everyone' : 'verified')}
        />
      </SettingsSection>
      <SettingsSection title="Who can message you" footer="People you already chat with can always reply.">
        <MessageRequestChoices />
      </SettingsSection>
      {FEATURES.calls && (
        <SettingsSection title="Who can call you">
          <ChoiceList id="who-can-call" label="Who can call you" value={settings.who_can_call || 'everyone'} onChange={(value) => void savePrivacy('who_can_call', value)} options={[['everyone', 'Everyone'], ['people_you_follow', 'People you follow'], ['no_one', 'No one']]} />
        </SettingsSection>
      )}
    </>
  );
}

export function MessageRequestsPage() {
  return (
    <>
      <Lead>Choose who can start a new chat with you. People you already chat with can always reply, and blocked accounts never can.</Lead>
      <MessageRequestChoices />
    </>
  );
}

/* ---------------- Mute and block ---------------- */

function useMutedChatRows(keys) {
  const { supabase } = useSettings();
  const userIds = keys.filter((key) => key.startsWith('user:')).map((key) => key.slice(5));
  const groupKey = keys.filter((key) => key.startsWith('group:')).map((key) => key.slice(6)).join(',');
  const people = usePeople(userIds);
  const [groups, setGroups] = useState({});
  useEffect(() => {
    const ids = groupKey ? groupKey.split(',') : [];
    if (!ids.length) return undefined;
    let active = true;
    void supabase.from('group_chats').select('id,name').in('id', ids).then(({ data }) => {
      if (active) setGroups(Object.fromEntries((data || []).map((group) => [group.id, group.name])));
    });
    return () => { active = false; };
  }, [groupKey, supabase]);
  return keys.map((key) => {
    if (key.startsWith('group:')) {
      const id = key.slice(6);
      return { key, person: { id, full_name: groups[id] || 'Trip chat', username: '' }, subtitle: 'Trip chat' };
    }
    const id = key.slice(5);
    const person = people.rows.find((row) => row.id === id) || { id, full_name: people.status === 'loading' ? 'Loading…' : 'Account unavailable' };
    return { key, person, subtitle: '' };
  });
}

export function MuteBlockPage() {
  const { supabase, userId, profile, chatInbox, saveProfile, setProfileRow, toast, go } = useSettings();
  const blockedIds = useMemo(() => profile?.blocked_users || [], [profile]);
  const mutedIds = useMemo(() => profile?.muted_users || [], [profile]);
  const blocked = usePeople(blockedIds);
  const muted = usePeople(mutedIds);
  const mutedChatKeys = useMemo(() => [...(chatInbox?.muted || [])], [chatInbox]);
  const mutedChats = useMutedChatRows(mutedChatKeys);
  const [busyId, setBusyId] = useState('');

  const unblock = async (person) => {
    setBusyId(person.id);
    const { updated, restored, error } = await setAccountBlocked(supabase, { userId, targetId: person.id, blocking: false });
    setBusyId('');
    if (error) {
      if (restored) setProfileRow(restored);
      toast(userError('Could not unblock this account.', error), 'error');
      return;
    }
    setProfileRow(updated);
    toast(`@${person.username || 'account'} unblocked.`);
  };
  const unmute = async (person) => {
    setBusyId(person.id);
    await saveProfile({ muted_users: (profile?.muted_users || []).filter((id) => id !== person.id) }, { ok: `@${person.username || 'account'} unmuted.` });
    setBusyId('');
  };

  return (
    <>
      <SettingsSection id="blocked-accounts" title="Blocked accounts" footer="Blocked people can’t see your profile, trips or posts, or message you. They aren’t told.">
        <LoadState state={blocked.status === 'ready' ? '' : blocked.status} what="blocked accounts" onRetry={() => {}} />
        {blocked.status === 'ready' && (blocked.rows.length
          ? blocked.rows.map((person) => <PersonRow key={person.id} person={person} actionLabel="Unblock" busy={busyId === person.id} onAction={() => void unblock(person)} />)
          : <Empty>You haven’t blocked anyone.</Empty>)}
      </SettingsSection>
      <SettingsSection id="muted-chats" title="Muted conversations" footer="Muted chats still arrive and show as unread, with no sound, banner or phone notification.">
        {mutedChats.length
          ? mutedChats.map(({ key, person, subtitle }) => (
            <PersonRow key={key} person={person} subtitle={subtitle} actionLabel="Unmute" onAction={() => { chatInbox.setMuted(key, false); toast(`${personName(person)} unmuted.`); }} />
          ))
          : <Empty>No muted chats. Hold a chat in Messages to mute it.</Empty>}
      </SettingsSection>
      <SettingsSection id="muted-accounts" title="Muted accounts" footer="Their posts and Reels stay out of your Home feed. They aren’t told.">
        <LoadState state={muted.status === 'ready' ? '' : muted.status} what="muted accounts" onRetry={() => {}} />
        {muted.status === 'ready' && (muted.rows.length
          ? muted.rows.map((person) => <PersonRow key={person.id} person={person} actionLabel="Unmute" busy={busyId === person.id} onAction={() => void unmute(person)} />)
          : <Empty>You haven’t muted anyone’s posts.</Empty>)}
      </SettingsSection>
      <div className="pt-2"><LinkRow id="restricted-link" icon={UserRoundX} label="Restricted accounts" onClick={() => go('restricted')} value={profile?.restricted_users?.length ? `${profile.restricted_users.length}` : ''} /></div>
    </>
  );
}

/* ---------------- Emergency & trip safety ---------------- */

export function SafetyPage() {
  const { supabase, userId, toast, onSafetyChanged, onOpenInfoPage } = useSettings();
  const [state, setState] = useState('loading');
  const [safety, setSafety] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setState((current) => (current === 'ready' ? current : 'loading'));
    const { data, error } = await fetchSafetySettings(supabase, userId);
    if (error) { setState(isMissingSchemaError(error) ? 'missing' : 'error'); return; }
    setSafety(data);
    setName(data.emergency_contact_name || '');
    setPhone(data.emergency_contact_phone || '');
    setState('ready');
  }, [supabase, userId]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const save = async (patch, ok) => {
    if (busy) return false;
    setBusy(true);
    const { data, error } = await saveSafetySettings(supabase, userId, patch);
    setBusy(false);
    if (error) {
      toast(isMissingSchemaError(error) ? 'Safety settings need the latest database update.' : userError('Could not save this safety setting.', error), 'error');
      return false;
    }
    setSafety(data);
    setName(data.emergency_contact_name || '');
    setPhone(data.emergency_contact_phone || '');
    onSafetyChanged(data);
    toast(ok);
    return true;
  };

  const saveContact = (event) => {
    event.preventDefault();
    const cleanName = name.trim().slice(0, 60);
    const cleanNumber = cleanPhone(phone);
    if (cleanNumber && !PHONE_PATTERN.test(cleanNumber)) { toast('Enter a valid phone number with the country code, e.g. +919876543210.', 'error'); return; }
    if (cleanNumber && !cleanName) { toast('Add a name for your emergency contact.', 'error'); return; }
    void save({ emergency_contact_name: cleanNumber ? cleanName : '', emergency_contact_phone: cleanNumber }, cleanNumber ? 'Emergency contact saved.' : 'Emergency contact removed.');
  };

  const ready = state === 'ready';
  return (
    <>
      <Lead>Only you can see these. In an emergency in India, call 112.</Lead>
      <LoadState state={ready ? '' : state} what="your safety settings" onRetry={() => void load()} />
      <SettingsSection title="Trusted emergency contact">
        <form onSubmit={saveContact} data-setting="emergency-contact">
          <Field label="Contact name"><input maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Mom, Rahul (brother)" disabled={!ready} className={ui.input} /></Field>
          <Field label="Phone number"><input type="tel" inputMode="tel" maxLength={20} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91 98765 43210" disabled={!ready} className={ui.input} /></Field>
          <Actions>
            <ActionButton type="submit" disabled={busy || !ready}>{busy ? 'Saving…' : 'Save contact'}</ActionButton>
            {safety?.emergency_contact_phone && (
              <a href={`tel:${safety.emergency_contact_phone}`} className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/[0.14] text-sm font-bold text-cp-ink"><Phone size={16} />Call {safety.emergency_contact_name || 'contact'}</a>
            )}
          </Actions>
        </form>
      </SettingsSection>
      <SettingsSection title="Live journey safety">
        <ToggleRow
          id="safety-checkin"
          icon={ShieldCheck}
          label="Safety check-in"
          description="During a trip you’re on, Home asks once a day if you’re okay, with one tap to call your emergency contact."
          checked={Boolean(safety?.safety_checkin)}
          disabled={!ready || busy}
          onChange={() => void save({ safety_checkin: !safety?.safety_checkin }, safety?.safety_checkin ? 'Safety check-in turned off.' : 'Safety check-in turned on.')}
        />
        <ToggleRow
          id="location-sharing"
          icon={MapPin}
          label="Share location with trip companions"
          description="Off by default. Caspian Pal never tracks your live location; when a trip feature uses it, only your companions on that trip see it."
          checked={Boolean(safety?.location_sharing)}
          disabled={!ready || busy}
          onChange={() => void save({ location_sharing: !safety?.location_sharing }, safety?.location_sharing ? 'Location sharing turned off.' : 'Location sharing turned on.')}
        />
      </SettingsSection>
      <div className="pt-2"><LinkRow id="safety-tips" icon={ShieldCheck} label="Travel safety tips" description="Meeting companions, verification and reporting." onClick={() => onOpenInfoPage('help')} /></div>
    </>
  );
}

export function ReportsPage() {
  const { supabase, userId } = useSettings();
  const [state, setState] = useState('loading');
  const [rows, setRows] = useState([]);
  const load = useCallback(async () => {
    setState((current) => (current === 'ready' ? current : 'loading'));
    const { data, error } = await supabase.from('user_reports')
      .select('id,reported_user_id,trip_id,reason,details,status,created_at')
      .eq('reporter_id', userId).order('created_at', { ascending: false }).limit(50);
    if (error) { setState(isMissingSchemaError(error) ? 'missing' : 'error'); return; }
    const reports = data || [];
    const personIds = [...new Set(reports.map((row) => row.reported_user_id).filter(Boolean))];
    const tripIds = [...new Set(reports.map((row) => row.trip_id).filter(Boolean))];
    const [peopleResult, tripResult] = await Promise.all([
      personIds.length ? supabase.from('profiles').select('id,username').in('id', personIds) : Promise.resolve({ data: [] }),
      tripIds.length ? supabase.from('trips').select('id,trip_code,title').in('id', tripIds) : Promise.resolve({ data: [] })
    ]);
    const people = new Map((peopleResult.data || []).map((person) => [person.id, person]));
    const trips = new Map((tripResult.data || []).map((trip) => [trip.id, trip]));
    setRows(reports.map((row) => ({ ...row, person: people.get(row.reported_user_id) || null, trip: trips.get(row.trip_id) || null })));
    setState('ready');
  }, [supabase, userId]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  return (
    <>
      <Lead>Reports are private. The person you report is never told who reported them.</Lead>
      <LoadState state={state === 'ready' ? '' : state} what="your reports" onRetry={() => void load()} />
      {state === 'ready' && !rows.length && <Empty>You haven’t reported anyone. Use Report on a profile or trip if something feels wrong.</Empty>}
      {state === 'ready' && rows.map((report) => (
        <article key={report.id} className="border-b border-white/[0.06] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-sm font-semibold text-cp-ink">{report.reason}</p>
            <StatusPill tone={report.status === 'resolved' || report.status === 'actioned' ? 'good' : report.status === 'dismissed' ? 'neutral' : 'accent'}>{String(report.status || 'open').replace(/_/g, ' ')}</StatusPill>
          </div>
          <p className="mt-0.5 text-xs text-cp-sub">
            {report.person ? `@${report.person.username}` : report.reported_user_id ? 'Account no longer available' : ''}
            {report.trip ? `${report.person ? ' · ' : ''}${report.trip.trip_code} ${report.trip.title}` : ''}
          </p>
          {report.details && <p className="mt-1 line-clamp-2 text-xs text-cp-faint">{report.details}</p>}
          <p className="mt-1 text-[11px] text-cp-faint">{formatDateTime(report.created_at)}</p>
        </article>
      ))}
    </>
  );
}
