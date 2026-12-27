// Your account, and Security and access.
import React, { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Activity, Archive, BadgeCheck, CalendarDays, Download, HeartCrack, KeyRound, Laptop, Lock, LogOut, Mail,
  MonitorSmartphone, ShieldCheck, Smartphone, Trash2, UserRound, Link2
} from 'lucide-react';
import { ui } from '../travelTheme';
import { VerificationFlow } from '../VerificationSheet';
import { Sheet, TravellerAvatar, VerifiedBadge } from '../travelUi';
import useReauthGuard from '../useReauthGuard';
import {
  DEACTIVATE_REASONS, DELETE_REASONS, DELETION_GRACE_DAYS, deactivateAccount, deletionDateLabel, reasonText, requestAccountDeletion
} from '../accountLifecycle';
import { isMissingSchemaError } from '../tripUtils';
import { errorReason, userError } from '../userMessages';
import { USERNAME_HINT, USERNAME_MAX, USERNAME_RE, USERNAME_RULE, cleanUsername, usernameSaveError, usernameTaken } from '../usernames';
import { identityLimitError, nameChangeCounts, nameStatus, saveIdentity, usernameStatus } from '../identityLimits';
import useNow from '../useNow';
import {
  ActionButton, Actions, ConfirmDialog, Field, Lead, LinkRow, Note, SettingsSection
} from './settingsKit';
import { formatDate, formatDateTime, personName, saveJsonFile, todayStamp, useSettings, useSettingsLayer } from './settingsContext';

const NATIVE_AUTH_CALLBACK_URL = 'me.caspianpal.app://login-callback';

/** The sign-in methods on the account: 'google', 'email'… */
const providersOf = (authUser) => [...new Set([
  ...(authUser?.app_metadata?.providers || []),
  ...(authUser?.identities || []).map((identity) => identity.provider)
].filter(Boolean))];

const failText = (fallback, error) => {
  const reason = errorReason(error);
  return reason === 'Try again.' ? fallback : `${fallback} ${reason}`;
};

/* ---------------- Your account ---------------- */

export function AccountPage() {
  const { go, onOpenProfilePanel } = useSettings();
  return (
    <>
      <LinkRow id="account-info" icon={UserRound} label="Account information" description="Username, email and when you joined." onClick={() => go('account-info')} />
      <LinkRow id="password" icon={KeyRound} label="Password and sign-in" description="Change or add a password, or get a reset link." onClick={() => go('password')} />
      <LinkRow id="security" icon={ShieldCheck} label="Security and access" description="Verification, this session and connected accounts." onClick={() => go('security')} />
      <LinkRow id="download-archive" icon={Download} label="Download your data" description="A copy of your profile, trips, posts and messages." onClick={() => go('archive')} />
      <SettingsSection title="Your content">
        <LinkRow id="content-archive" icon={Archive} label="Archive" description="Posts you archived and stories that have ended." onClick={() => onOpenProfilePanel('archive')} />
        <LinkRow id="your-activity" icon={Activity} label="Your activity" description="Your likes, comments and time spent in the app." onClick={() => onOpenProfilePanel('activity')} />
      </SettingsSection>
      <div className="pt-3">
        <LinkRow id="deactivate" icon={HeartCrack} label="Deactivate or delete" description="Take a break, or delete your account." onClick={() => go('deactivate')} />
      </div>
    </>
  );
}

// The username and name limits under each field; amber with a lock while a field is locked.
function LimitHint({ field, limit, locked, before = '' }) {
  return (
    <>
      {before && !locked && <span className="block">{before}</span>}
      <span data-identity-hint={field} className={`flex items-start gap-1 ${locked ? 'text-amber-300' : ''}`}>
        {locked && <Lock size={12} aria-hidden className="mt-px shrink-0" />}
        <span>{limit.hint}</span>
      </span>
    </>
  );
}

export function AccountInfoPage() {
  const { supabase, userId, profile, authUser, saveProfile, setProfileRow, toast, go, onIdentityUpdated } = useSettings();
  const now = useNow();
  const usernameLimit = usernameStatus(profile, now);
  const nameLimit = nameStatus(profile, now);
  const usernameLocked = Boolean(profile) && usernameLimit.locked;
  const nameLocked = Boolean(profile) && nameLimit.locked;
  const [seeded, setSeeded] = useState(Boolean(profile));
  const [name, setName] = useState(profile?.full_name || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!seeded && profile) {
    setSeeded(true);
    setName(profile.full_name || '');
    setUsername(profile.username || '');
    setBio(profile.bio || '');
  }
  const changed = Boolean(profile) && (
    name.trim() !== (profile.full_name || '') || username !== (profile.username || '') || bio.trim() !== (profile.bio || '')
  );

  const submit = async (event) => {
    event.preventDefault();
    if (busy || !changed) return;
    const nextUsername = username.trim().replace(/^@/, '').toLowerCase();
    const nextName = name.trim().slice(0, 100);
    if (!USERNAME_RE.test(nextUsername)) {
      setError(USERNAME_RULE);
      return;
    }
    const usernameChanged = nextUsername !== (profile?.username || '');
    const nameChanged = nextName !== String(profile?.full_name || '').trim();
    const bioChanged = bio.trim() !== (profile?.bio || '');
    if (usernameChanged && usernameLimit.locked) {
      setError(usernameLimit.hint);
      return;
    }
    if (nameChanged && nameLimit.locked && nameChangeCounts(profile?.full_name, nextName)) {
      setError(nameLimit.hint);
      return;
    }
    setBusy(true);
    setError('');
    if (usernameChanged) {
      let taken = false;
      try {
        taken = await usernameTaken(supabase, nextUsername, userId);
      } catch (lookupError) {
        setBusy(false);
        setError(userError('Could not check that username.', lookupError));
        return;
      }
      if (taken) {
        setBusy(false);
        setError(`${nextUsername} is taken. Try another one.`);
        return;
      }
    }
    // Username and name go through update_profile_identity, which applies the limits.
    if (usernameChanged || nameChanged) {
      const { data, error: identityError } = await saveIdentity(supabase, userId, {
        username: usernameChanged ? nextUsername : null,
        fullName: nameChanged ? nextName : null
      });
      if (identityError || !data) {
        setBusy(false);
        setError(identityLimitError(identityError) || usernameSaveError(identityError)
          || userError('Could not save your account information.', identityError));
        return;
      }
      setProfileRow(data);
      onIdentityUpdated({ username: data.username, full_name: data.full_name || null });
    }
    if (bioChanged) {
      await saveProfile(
        { bio: bio.trim().slice(0, 150) || null },
        { ok: 'Account information saved.', fail: 'Could not save your bio.' }
      );
    } else {
      toast('Account information saved.');
    }
    setBusy(false);
  };

  const provider = providersOf(authUser).includes('google') ? 'Google' : 'Email';
  return (
    <>
      <div className="flex items-center gap-3 px-4 py-3">
        <TravellerAvatar profile={profile} size="h-14 w-14" />
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-base font-bold text-cp-ink"><span className="truncate">{personName(profile)}</span><VerifiedBadge verified={profile?.is_verified} size={15} /></p>
          {profile?.username && <p className="truncate text-sm text-cp-sub">{profile.username}</p>}
        </div>
      </div>
      <form onSubmit={submit} data-setting="edit-account">
        <Field label="Name" hint={profile ? <LimitHint field="full_name" limit={nameLimit} locked={nameLocked} /> : ''}>
          <input maxLength={100} value={name} disabled={nameLocked} onChange={(event) => { setName(event.target.value); setError(''); }} className={`${ui.input} disabled:cursor-not-allowed disabled:opacity-60`} autoComplete="name" aria-label="Name" />
        </Field>
        <Field label="Username" hint={profile ? <LimitHint field="username" limit={usernameLimit} locked={usernameLocked} before={USERNAME_HINT} /> : USERNAME_HINT}>
          <span className="relative block">
            <input maxLength={USERNAME_MAX} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} disabled={usernameLocked} onChange={(event) => { setUsername(cleanUsername(event.target.value)); setError(''); }} className={`${ui.input} disabled:cursor-not-allowed disabled:opacity-60`} aria-label="Username" />
          </span>
        </Field>
        <Field label="Bio" hint={`${bio.length}/150`}><textarea maxLength={150} rows={3} value={bio} onChange={(event) => setBio(event.target.value)} placeholder="Weekend trekker from Pune. Always up for a mountain trip." className={ui.textarea} /></Field>
        {error && <p role="alert" className="px-4 text-xs text-cp-danger">{error}</p>}
        <Actions><ActionButton type="submit" disabled={busy || !changed}>{busy ? 'Saving…' : 'Save'}</ActionButton></Actions>
      </form>
      <SettingsSection title="Details">
        <LinkRow id="account-email" icon={Mail} label="Email" value={authUser?.email || '–'} onClick={() => toast('Your email comes from your sign-in account and can’t be changed here.')} />
        <LinkRow id="account-verified" icon={BadgeCheck} label="Verified" value={profile?.is_verified ? 'Yes' : 'Not yet'} onClick={() => go('verification')} />
        <LinkRow id="account-joined" icon={CalendarDays} label="Joined" value={formatDate(authUser?.created_at || profile?.created_at) || '–'} onClick={() => {}} />
        <LinkRow id="account-type" icon={Lock} label="Account type" value={profile?.is_private ? 'Private' : 'Public'} onClick={() => go('audience')} />
        <LinkRow id="account-signin" icon={Link2} label="Sign-in method" value={provider} onClick={() => go('connected')} />
      </SettingsSection>
    </>
  );
}

// Where a Google password is changed, without leaving the app: Google manages it, so this explains
// how, and how the account is protected.
function GoogleSecuritySheet({ hasPassword, onClose }) {
  useSettingsLayer(true, onClose);
  return (
    <Sheet title="Google account security" onClose={onClose}>
      <div data-google-security="" className="space-y-5 pb-2 text-[13.5px] leading-relaxed text-cp-ink-2">
        <p className="text-cp-sub">You sign in with Google, so your Google password and 2-Step Verification protect Caspian Pal too.</p>
        <section>
          <h3 className="text-sm font-bold text-cp-ink">Change your Google password</h3>
          <ol className="mt-2 space-y-1.5">
            {['Open Settings on your phone', 'Tap Google, then Manage your Google Account', 'Open Security, then Password'].map((step, index) => (
              <li key={step} className="flex gap-3">
                <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-[11px] font-bold tabular-nums text-white">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-cp-sub">To sign out other phones, use Security and access → Apps and sessions here.</p>
        </section>
        <section className="border-t border-white/[0.06] pt-4">
          <h3 className="text-sm font-bold text-cp-ink">{hasPassword ? 'Your Caspian Pal password' : 'Add a Caspian Pal password'}</h3>
          <p className="mt-1 text-cp-sub">{hasPassword ? 'Separate from Google. Change it on the Password page.' : 'Optional. Lets you sign in with your email as well as Google.'}</p>
        </section>
        <button type="button" onClick={onClose} className={`${ui.secondary} h-11 w-full text-sm`}>Done</button>
      </div>
    </Sheet>
  );
}

export function PasswordPage() {
  const { supabase, authUser, toast } = useSettings();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [googleSheet, setGoogleSheet] = useState(false);
  const [guard, reauthSheet] = useReauthGuard({ supabase, authUser });
  const providers = providersOf(authUser);
  const google = providers.includes('google');
  const hasPassword = providers.includes('email');
  const email = authUser?.email || '';

  const save = async () => {
    setBusy('save');
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy('');
    if (updateError) {
      setError(failText('Could not change your password.', updateError));
      return;
    }
    setPassword('');
    setConfirm('');
    toast(hasPassword ? 'Password changed.' : 'Password added.');
  };

  const submit = (event) => {
    event.preventDefault();
    if (busy) return;
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('The passwords don’t match.'); return; }
    setError('');
    void guard(hasPassword ? 'To change your password' : 'To add a password', save);
  };

  const sendReset = async () => {
    if (!email || busy) return;
    setBusy('reset');
    const redirectTo = Capacitor.isNativePlatform() ? NATIVE_AUTH_CALLBACK_URL : window.location.origin;
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    setBusy('');
    if (resetError) toast(failText('Could not send the reset link.', resetError), 'error');
    else toast(`Reset link sent to ${email}.`);
  };

  return (
    <>
      {google && (
        <LinkRow
          id="google-security"
          icon={ShieldCheck}
          label="Google account security"
          description="Your Google password protects this account."
          onClick={() => setGoogleSheet(true)}
          chevron
        />
      )}
      <SettingsSection title={hasPassword ? 'Change your password' : 'Caspian Pal password'} footer={hasPassword ? '' : 'Optional. Sign in with your email as well as Google.'}>
        <form onSubmit={submit} data-setting="change-password">
          <Field label="New password"><input type="password" autoComplete="new-password" value={password} onChange={(event) => { setPassword(event.target.value); setError(''); }} className={ui.input} /></Field>
          <Field label="Confirm new password"><input type="password" autoComplete="new-password" value={confirm} onChange={(event) => { setConfirm(event.target.value); setError(''); }} className={ui.input} /></Field>
          {error && <p role="alert" className="px-4 text-xs text-cp-danger">{error}</p>}
          <Actions><ActionButton type="submit" disabled={Boolean(busy) || !password}>{busy === 'save' ? 'Saving…' : hasPassword ? 'Change password' : 'Add password'}</ActionButton></Actions>
        </form>
      </SettingsSection>
      {hasPassword && (
        <SettingsSection title="Forgot your password?">
          <Note className="py-0">We’ll email a reset link to {email || 'your sign-in email'}.</Note>
          <Actions><ActionButton tone="secondary" disabled={Boolean(busy) || !email} onClick={() => void sendReset()} data-setting="reset-link">{busy === 'reset' ? 'Sending…' : 'Email me a reset link'}</ActionButton></Actions>
        </SettingsSection>
      )}
      {googleSheet && <GoogleSecuritySheet hasPassword={hasPassword} onClose={() => setGoogleSheet(false)} />}
      {reauthSheet}
    </>
  );
}

// Everything the account owns, newest first, 1,000 rows at a time.
async function collectArchive(supabase, userId) {
  const fetchAll = async (table, ownerField = 'user_id') => {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from(table).select('*').eq(ownerField, userId).range(offset, offset + 999);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 1000) return rows;
    }
  };
  // Tables that older databases may not have yet are left empty instead of failing the export.
  const optional = async (table, ownerField) => {
    try {
      return await fetchAll(table, ownerField);
    } catch (error) {
      if (isMissingSchemaError(error)) return [];
      throw error;
    }
  };
  const [profileResult, posts, reels, stories, postComments, reelComments, hostedTrips, memberships, joinRequests, savedTrips,
    sentMessages, receivedMessages, groupMessages, following, followers, reports, safety] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).single(),
    fetchAll('posts'),
    fetchAll('reels'),
    optional('stories'),
    fetchAll('post_comments'),
    fetchAll('reel_comments'),
    optional('trips', 'creator_id'),
    optional('trip_members'),
    optional('trip_requests', 'requester_id'),
    optional('saved_trips'),
    optional('direct_messages', 'sender_id'),
    optional('direct_messages', 'recipient_id'),
    optional('group_messages', 'sender_id'),
    optional('follows', 'follower_id'),
    optional('follows', 'following_id'),
    optional('user_reports', 'reporter_id'),
    optional('user_safety_settings')
  ]);
  if (profileResult.error) throw profileResult.error;
  const { data: upiId } = await supabase.rpc('caspian_my_upi_id');
  return {
    exported_at: new Date().toISOString(),
    app: 'Caspian Pal',
    account: profileResult.data,
    upi_id: upiId || null,
    trips: { hosted: hostedTrips, memberships, join_requests: joinRequests, saved: savedTrips },
    posts,
    reels,
    stories,
    comments: { posts: postComments, reels: reelComments },
    messages: { direct_sent: sentMessages, direct_received: receivedMessages, trip_chats_sent: groupMessages },
    connections: { following, followers },
    safety: { reports_sent: reports, settings: safety }
  };
}

// Builds the archive and saves it, after "Verify it's you" (it holds your private messages).
function useArchiveDownload() {
  const { supabase, userId, authUser, toast } = useSettings();
  const [busy, setBusy] = useState(false);
  const [guard, reauthSheet] = useReauthGuard({ supabase, authUser });
  const run = async () => {
    setBusy(true);
    try {
      const archive = await collectArchive(supabase, userId);
      const result = await saveJsonFile(`caspian-pal-data-${todayStamp()}.json`, archive);
      if (result !== 'cancelled') toast('Your data archive is ready.');
    } catch (error) {
      toast(failText('Could not prepare your archive.', error), 'error');
    } finally {
      setBusy(false);
    }
  };
  const download = () => { if (!busy) void guard('To download your data', run); };
  return { busy, download, reauthSheet };
}

export function ArchivePage() {
  const { busy, download, reauthSheet } = useArchiveDownload();
  return (
    <>
      <Lead>A JSON file of your Caspian Pal data, made on this phone in a few seconds.</Lead>
      <SettingsSection title="What’s included">
        <ul className="divide-y divide-white/[0.06] px-4 text-sm text-cp-ink-3">
          {['Your profile and settings', 'Trips you host, joined, requested or saved', 'Posts, Reels, stories and comments', 'Direct messages and trip chat messages', 'Who you follow and who follows you', 'Reports you made and your safety settings'].map((item) => (
            <li key={item} className="py-2">{item}</li>
          ))}
        </ul>
      </SettingsSection>
      <Actions><ActionButton disabled={busy} onClick={download} data-setting="archive-download"><Download size={17} />{busy ? 'Preparing your archive…' : 'Download archive'}</ActionButton></Actions>
      <Note>It contains your private messages. Keep it somewhere safe.</Note>
      {reauthSheet}
    </>
  );
}

// Why you're leaving, then "Verify it's you", then the account is deactivated or scheduled for
// deletion and you're logged out.
function LeaveSheet({ kind, busy, onSubmit, onClose }) {
  const reasons = kind === 'delete' ? DELETE_REASONS : DEACTIVATE_REASONS;
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [deleteOn] = useState(() => deletionDateLabel(new Date(Date.now() + DELETION_GRACE_DAYS * 86400000).toISOString()));
  useSettingsLayer(true, onClose);
  return (
    <Sheet title={kind === 'delete' ? 'Why are you leaving?' : 'Why are you taking a break?'} onClose={onClose} busy={busy}>
      <div data-leave-sheet={kind} className="pb-1">
        <fieldset className="min-w-0">
          <legend className="sr-only">Reason</legend>
          <div className="divide-y divide-white/[0.06]">
            {reasons.map((item) => (
              <label key={item} className="flex min-h-12 cursor-pointer items-center gap-3 py-2 text-[14.5px] text-cp-ink">
                <input type="radio" name={`leave-${kind}`} value={item} checked={reason === item} onChange={() => setReason(item)} className="h-4 w-4 shrink-0 accent-[#2563EB]" data-leave-reason={item} />
                <span className="min-w-0 flex-1">{item}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {reason && (
          <textarea
            value={details}
            maxLength={300}
            rows={2}
            onChange={(event) => setDetails(event.target.value)}
            placeholder={reason === 'Something else' ? 'Tell us a little more' : 'Anything else? (optional)'}
            aria-label="More details"
            data-leave-details=""
            className={`${ui.textarea} mt-3`}
          />
        )}
        <p className="mt-4 text-[13px] leading-relaxed text-cp-sub" data-leave-summary="">
          {kind === 'delete'
            ? `Your account is hidden now and deleted for good on ${deleteOn}. Sign in before then to keep it.`
            : 'Your profile, posts and trips are hidden until you sign in again.'}
        </p>
        <button
          type="button"
          disabled={!reason || busy || (reason === 'Something else' && !details.trim())}
          onClick={() => onSubmit(reasonText(reason, details))}
          data-leave-submit={kind}
          className={`mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-bold text-white transition active:scale-[0.98] disabled:opacity-40 ${kind === 'delete' ? 'bg-rose-600' : 'bg-[#2563EB]'}`}
        >
          {busy ? 'One moment…' : kind === 'delete' ? 'Delete account' : 'Deactivate account'}
        </button>
      </div>
    </Sheet>
  );
}

export function DeactivatePage() {
  const { supabase, authUser, profile, toast, onLogout } = useSettings();
  const [leaving, setLeaving] = useState('');
  const [busy, setBusy] = useState(false);
  const [guard, reauthSheet] = useReauthGuard({ supabase, authUser });
  const archive = useArchiveDownload();

  const finish = async (kind, reason, retried = false) => {
    setBusy(true);
    try {
      if (kind === 'delete') {
        const result = await requestAccountDeletion(supabase, reason);
        toast(`Your account will be deleted on ${deletionDateLabel(result.deletion_scheduled_for)}. Sign in before then to keep it.`);
      } else {
        await deactivateAccount(supabase, reason);
        toast('Your account is deactivated. Sign in any time to come back.');
      }
      setLeaving('');
      setBusy(false);
      onLogout();
    } catch (error) {
      setBusy(false);
      // The server wants a fresher sign-in than this phone thought: ask once more.
      if (error.reauth && !retried) {
        void guard(kind === 'delete' ? 'To delete your account' : 'To deactivate your account', () => finish(kind, reason, true), { force: true });
        return;
      }
      toast(error.message, 'error');
    }
  };

  const submit = (reason) => {
    const kind = leaving;
    void guard(kind === 'delete' ? 'To delete your account' : 'To deactivate your account', () => finish(kind, reason));
  };

  return (
    <>
      <div className="flex items-center gap-3 px-4 py-3">
        <TravellerAvatar profile={profile} size="h-12 w-12" />
        <div className="min-w-0"><p className="truncate font-bold text-cp-ink">{personName(profile)}</p>{profile?.username && <p className="truncate text-sm text-cp-sub">{profile.username}</p>}</div>
      </div>
      <SettingsSection title="Deactivate">
        <Note className="py-1 text-[13px] text-cp-sub">Hide your profile, posts and trips. Sign in again to come back.</Note>
        <Actions>
          <ActionButton tone="secondary" onClick={() => setLeaving('deactivate')} data-setting="deactivate-button"><LogOut size={17} />Deactivate account</ActionButton>
        </Actions>
      </SettingsSection>
      <SettingsSection title="Delete">
        <Note className="py-1 text-[13px] text-cp-sub">Deleted for good {DELETION_GRACE_DAYS} days after you ask. Sign in before then to keep it.</Note>
        <Actions>
          <ActionButton tone="secondary" disabled={archive.busy} onClick={archive.download} data-setting="download-first"><Download size={16} />{archive.busy ? 'Preparing your archive…' : 'Download my data first'}</ActionButton>
          <ActionButton tone="dangerOutline" onClick={() => setLeaving('delete')} data-setting="delete-button"><Trash2 size={16} />Delete account</ActionButton>
        </Actions>
      </SettingsSection>
      {leaving && <LeaveSheet key={leaving} kind={leaving} busy={busy} onSubmit={submit} onClose={() => { if (!busy) setLeaving(''); }} />}
      {reauthSheet}
      {archive.reauthSheet}
    </>
  );
}

/* ---------------- Security and access ---------------- */

export function SecurityPage() {
  const { go } = useSettings();
  return (
    <>
      <Lead>Manage your account’s security and keep track of where you’re signed in.</Lead>
      <LinkRow id="security-status" icon={ShieldCheck} label="Security" description="Your verification status and how your account is protected." onClick={() => go('verification')} />
      <LinkRow id="sessions" icon={MonitorSmartphone} label="Apps and sessions" description="See this device’s session and sign out everywhere else." onClick={() => go('sessions')} />
      <LinkRow id="connected" icon={Link2} label="Connected accounts" description="The Google or email sign-in linked to your account." onClick={() => go('connected')} />
    </>
  );
}

export function VerificationPage() {
  const { supabase, userId, authUser, go, isAdmin, onOpenAdminReview, onVerified, onOpenLegal } = useSettings();
  const providers = providersOf(authUser);
  return (
    <>
      <SettingsSection title="Government ID verification">
        <div className="px-4 py-2" data-setting="request-verification">
          <VerificationFlow supabase={supabase} userId={userId} intent="settings" onVerified={onVerified} onOpenPrivacy={() => onOpenLegal('privacy', 'government-id')} />
        </div>
      </SettingsSection>
      {isAdmin && (
        <SettingsSection title="Admin">
          <LinkRow id="admin-id-review" icon={ShieldCheck} label="ID review" description="Approve, reject or revoke members' government ID checks." onClick={onOpenAdminReview} />
        </SettingsSection>
      )}
      <SettingsSection title="Password protection">
        <LinkRow
          id="password-protection"
          icon={KeyRound}
          label={providers.includes('google') ? 'Protected by Google sign-in' : providers.includes('email') ? 'Password is set' : 'Sign-in method'}
          description={providers.includes('email') ? 'You can also sign in with your email and password.' : 'Your Google password and 2-Step Verification protect your account.'}
          onClick={() => go('password')}
        />
      </SettingsSection>
    </>
  );
}

const deviceSummary = () => {
  const agent = navigator.userAgent || '';
  const mobile = /Mobile|Android|iPhone|iPad/i.test(agent);
  const app = Capacitor.isNativePlatform() ? 'Caspian Pal for Android'
    : /Edg\//.test(agent) ? 'Microsoft Edge'
      : /Chrome\//.test(agent) ? 'Google Chrome'
        : /Firefox\//.test(agent) ? 'Mozilla Firefox'
          : /Safari\//.test(agent) ? 'Safari' : 'Web browser';
  const system = /Android/i.test(agent) ? 'Android' : /iPhone|iPad/i.test(agent) ? 'iOS' : /Windows/i.test(agent) ? 'Windows' : /Mac OS/i.test(agent) ? 'macOS' : /Linux/i.test(agent) ? 'Linux' : '';
  return { mobile, app, system };
};

export function SessionsPage() {
  const { supabase, authUser, toast } = useSettings();
  const [session, setSession] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [device] = useState(deviceSummary);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => { if (active) setSession(data?.session || null); });
    return () => { active = false; };
  }, [supabase]);

  const [guard, reauthSheet] = useReauthGuard({ supabase, authUser });
  const signOutOthers = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    setBusy(false);
    if (error) toast(failText('Could not sign out your other sessions.', error), 'error');
    else toast('Signed out of all other sessions.');
  };

  const DeviceIcon = device.mobile ? Smartphone : Laptop;
  return (
    <>
      <SettingsSection title="Current session">
        <div className="flex items-start gap-3 px-4 py-3" data-setting="current-session">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/15 text-cp-link"><DeviceIcon size={20} /></span>
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-cp-ink">{device.app}{device.system ? ` · ${device.system}` : ''}</p>
            <p className="text-xs font-semibold text-cp-good">Active now · this device</p>
            {authUser?.email && <p className="mt-1 truncate text-xs text-cp-sub">Signed in as {authUser.email}</p>}
            {authUser?.last_sign_in_at && <p className="text-xs text-cp-sub">Last sign-in {formatDateTime(authUser.last_sign_in_at)}</p>}
            {session?.expires_at && <p className="text-xs text-cp-faint">Session renews automatically (next {formatDateTime(session.expires_at * 1000)})</p>}
          </div>
        </div>
      </SettingsSection>
      <SettingsSection title="Other sessions" footer="Signs you out of Caspian Pal on every other phone and browser. You stay signed in here.">
        <Actions><ActionButton tone="secondary" onClick={() => setConfirming(true)} data-setting="sign-out-others"><LogOut size={16} />Sign out of all other sessions</ActionButton></Actions>
      </SettingsSection>
      {confirming && (
        <ConfirmDialog title="Sign out of all other sessions?" confirmLabel="Sign out others" tone="primary" busy={busy} onConfirm={() => { setConfirming(false); void guard('To sign out other devices', signOutOthers); }} onCancel={() => setConfirming(false)}>
          You’ll stay signed in on this device.
        </ConfirmDialog>
      )}
      {reauthSheet}
    </>
  );
}

const PROVIDER_LABELS = { google: 'Google', email: 'Email and password', apple: 'Apple' };

export function ConnectedPage() {
  const { authUser } = useSettings();
  const identities = authUser?.identities || [];
  const providers = providersOf(authUser);
  const rows = providers.length ? providers : ['google'];
  return (
    <>
      <Lead>These are the accounts you use to sign in to Caspian Pal.</Lead>
      {rows.map((provider) => {
        const identity = identities.find((item) => item.provider === provider);
        const email = identity?.identity_data?.email || authUser?.email || '';
        return (
          <div key={provider} className="flex items-center gap-3 px-4 py-3" data-setting={`connected-${provider}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.1] text-sm font-black text-cp-ink">{provider === 'google' ? 'G' : <Mail size={18} />}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-cp-ink">{PROVIDER_LABELS[provider] || provider}</p>
              <p className="truncate text-xs text-cp-sub">{email}{identity?.created_at ? ` · since ${formatDate(identity.created_at)}` : ''}</p>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-cp-good">Connected</span>
          </div>
        );
      })}
      {!providers.includes('email') && (
        <Note>Your Google account is your only way to sign in, so it can’t be disconnected. To change it, contact support.</Note>
      )}
    </>
  );
}
