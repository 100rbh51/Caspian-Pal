// Support and feedback, from the side drawer and Settings > Additional resources:
//   1. Trip and verification help: the ID check, common trip join questions, safety check-in.
//   2. Bugs and suggestions: a short form saved to app_feedback (20261231190000) with the part of
//      the app it is about, the app version and the platform, plus what you sent and where it is.
//      Admins also see everyone's feedback here and set its status.
//   3. Safety and privacy: the Privacy Policy and the safety tools in Settings.
//   4. Help Centre: Help and safety, Terms of Service, guidelines and contact.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  BadgeCheck, BookOpen, Bug, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock3, FileText, Flag, Headset,
  LifeBuoy, Lightbulb, Lock, Luggage, ShieldAlert, ShieldCheck, UserX
} from 'lucide-react';
import DrawerScreen from './DrawerScreen';
import { loadVerificationStatus } from './useDrawerStats';
import { mergeClasses, ui } from '../travelTheme';
import { isMissingSchemaError } from '../tripUtils';
import { errorReason, userError } from '../userMessages';

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';
const MESSAGE_MIN = 5;
const MESSAGE_MAX = 2000;
const FEEDBACK_COLUMNS = 'id,category,message,screen,status,created_at';

// Where in the app the report is about. The drawer passes the tab it was opened from.
const SCREENS = ['Home', 'Explore and trips', 'Reels', 'Messages', 'Search', 'Profile', 'Settings', 'Other'];
const SCREEN_FOR_TAB = { home: 'Home', trips: 'Explore and trips', reels: 'Reels', message: 'Messages', search: 'Search', profile: 'Profile', settings: 'Settings' };
const STATUS = {
  new: ['Received', 'bg-white/[0.07] text-cp-sub'],
  reviewing: ['Reviewing', 'bg-[#2563EB]/[0.14] text-cp-link-soft'],
  planned: ['Planned', 'bg-amber-500/[0.14] text-amber-300'],
  done: ['Done', 'bg-emerald-500/[0.14] text-cp-good']
};
const CATEGORY_LABEL = { bug: 'Bug', suggestion: 'Suggestion' };

const VERIFY_DETAIL = {
  verified: 'Your government ID is verified.',
  pending: 'Your ID is with our review team.',
  none: 'Verify your government ID to host or join trips.'
};

// What people most often ask about joining trips. Kept to what the app actually does.
const JOIN_FAQ = [
  ['Why can’t I ask to join a trip?', 'Hosting or joining a trip needs a verified government ID. Verify once and you can ask to join any open trip.'],
  ['My request is still waiting', 'The host reviews every request and decides who joins. The request shows on the trip until they answer.'],
  ['The trip is full or closed', 'Hosts set the group size, and a trip stops taking requests once it moves past planning. Save it to keep it handy, or find a similar one in Explore.'],
  ['Someone on a trip made me uncomfortable', 'Block and report them from their profile. Reports are private and our team reviews every one. In danger, call 112.']
];

const dayLabel = (value) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const Card = ({ title, id, children, className = '' }) => (
  <section aria-labelledby={`support-${id}`} data-support-section={id} className={mergeClasses('scroll-mt-2 border-b border-white/[0.06] py-5 last:border-b-0', className)}>
    <h2 id={`support-${id}`} className="text-[15px] font-bold text-cp-ink">{title}</h2>
    {children}
  </section>
);

function Row({ icon: Icon, title, detail, onClick, id, trailing = null }) {
  return (
    <li>
      <button type="button" onClick={onClick} data-support-row={id} className="flex min-h-[52px] w-full items-center gap-3 py-2.5 text-left transition active:opacity-70">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink-2"><Icon size={17} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-cp-ink">{title}</span>
          {detail && <span className="mt-0.5 block text-xs leading-snug text-cp-sub">{detail}</span>}
        </span>
        {trailing}
        <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
      </button>
    </li>
  );
}

const StatusChip = ({ status }) => {
  const [label, tone] = STATUS[status] || STATUS.new;
  return <span data-feedback-status={status} className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>;
};

function JoinHelp() {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" aria-expanded={open} aria-controls="support-join-faq" onClick={() => setOpen((value) => !value)} data-support-row="trip-join" className="flex min-h-[52px] w-full items-center gap-3 py-2.5 text-left transition active:opacity-70">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink-2"><Luggage size={17} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-cp-ink">Trip join issues</span>
          <span className="mt-0.5 block text-xs leading-snug text-cp-sub">Requests, full trips and who decides.</span>
        </span>
        <ChevronDown size={17} aria-hidden className={`shrink-0 text-cp-faint transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <dl id="support-join-faq" data-support-faq="" className="mb-2 space-y-3 rounded-xl bg-white/[0.03] p-3">
          {JOIN_FAQ.map(([question, answer]) => (
            <div key={question}>
              <dt className="text-[13px] font-semibold text-cp-ink">{question}</dt>
              <dd className="mt-0.5 text-xs leading-relaxed text-cp-sub">{answer}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

// The bug and suggestion form, with what you sent before.
function FeedbackForm({ supabase, userId, initialScreen }) {
  const [category, setCategory] = useState('bug');
  const [screen, setScreen] = useState(SCREENS.includes(initialScreen) ? initialScreen : 'Other');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [history, setHistory] = useState([]);

  const loadHistory = useCallback(async () => {
    if (!userId) return;
    const { data, error: historyError } = await supabase.from('app_feedback').select(FEEDBACK_COLUMNS)
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(10);
    if (!historyError) setHistory(data || []);
  }, [supabase, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadHistory(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadHistory]);

  const submit = async (event) => {
    event.preventDefault();
    const text = message.trim();
    if (busy || !userId) return;
    if (text.length < MESSAGE_MIN) {
      setError(category === 'bug' ? 'Tell us a little about what went wrong.' : 'Tell us a little about your idea.');
      return;
    }
    setBusy(true);
    setError('');
    const { data, error: insertError } = await supabase.from('app_feedback').insert({
      category,
      message: text.slice(0, MESSAGE_MAX),
      screen,
      app_version: APP_VERSION.slice(0, 20),
      platform: Capacitor.getPlatform()
    }).select(FEEDBACK_COLUMNS).single();
    setBusy(false);
    if (insertError) {
      setError(isMissingSchemaError(insertError)
        ? 'Feedback isn’t set up on the server yet. Use Contact support below instead.'
        : insertError.code === 'P0001' ? errorReason(insertError) : userError('Could not send this.', insertError));
      return;
    }
    setMessage('');
    setSent(category);
    if (data) setHistory((rows) => [data, ...rows].slice(0, 10));
    else void loadHistory();
  };

  return (
    <>
      <p className="mt-1 text-xs leading-relaxed text-cp-sub">Found something broken, or have an idea for your trips? It goes straight to the Caspian Pal team.</p>
      {sent ? (
        <div role="status" data-feedback-sent={sent} className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          <CheckCircle2 size={18} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            {sent === 'bug' ? 'Thanks. We’ll look into this bug.' : 'Thanks for the idea.'} You can follow it below.
            <button type="button" onClick={() => setSent('')} className="cp-hit ml-1 font-semibold text-cp-ink underline">Send another</button>
          </span>
        </div>
      ) : (
        <form onSubmit={submit} data-feedback-form="" className="mt-3 space-y-3">
          <div role="radiogroup" aria-label="Type" className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1">
            {[['bug', 'Report a bug', Bug], ['suggestion', 'Suggest an idea', Lightbulb]].map(([key, label, Icon]) => {
              const on = category === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-feedback-category={key}
                  onClick={() => { setCategory(key); setError(''); }}
                  className={`flex h-11 items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold transition-colors ${on ? 'bg-[#2563EB] text-white' : 'text-cp-sub hover:text-cp-ink'}`}
                >
                  <Icon size={15} aria-hidden />{label}
                </button>
              );
            })}
          </div>
          <label className={ui.label}>Where in the app
            <select value={screen} onChange={(event) => setScreen(event.target.value)} data-feedback-screen="" className={`${ui.input} mt-1`}>
              {SCREENS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label className={ui.label}>{category === 'bug' ? 'What happened?' : 'Your idea'}
            <textarea
              rows={4}
              maxLength={MESSAGE_MAX}
              value={message}
              data-feedback-message=""
              onChange={(event) => { setMessage(event.target.value); setError(''); }}
              placeholder={category === 'bug'
                ? 'What did you do, what happened, and what did you expect? Steps to repeat it help us fix it.'
                : 'What would make planning or joining trips better for you?'}
              className={`${ui.textarea} mt-1`}
            />
            <span className="mt-1 block text-right text-[11px] font-normal text-cp-faint">{message.length}/{MESSAGE_MAX}</span>
          </label>
          {error && <p role="alert" className="text-xs text-cp-danger">{error}</p>}
          <button type="submit" disabled={busy} data-feedback-submit="" className={`${ui.primary} h-11 w-full text-sm`}>
            {busy ? 'Sending…' : category === 'bug' ? 'Send bug report' : 'Send suggestion'}
          </button>
          <p className="text-[11px] leading-relaxed text-cp-faint">
            We add the app version ({APP_VERSION}) and your device type so we can repeat the problem. Never your messages or location.
          </p>
        </form>
      )}
      {history.length > 0 && (
        <div data-feedback-history="" className="mt-4 border-t border-white/[0.08] pt-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-cp-sub">What you sent</h3>
          <ul className="mt-2 space-y-2.5">
            {history.map((item) => (
              <li key={item.id} className="text-xs">
                <span className="flex items-center justify-between gap-2 text-cp-sub">
                  <span className="min-w-0 truncate">{CATEGORY_LABEL[item.category] || 'Feedback'} · {item.screen || 'Other'} · {dayLabel(item.created_at)}</span>
                  <StatusChip status={item.status} />
                </span>
                <span className="mt-0.5 line-clamp-2 block text-cp-ink">{item.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// Admins only: everyone's feedback, newest first, with its status.
function MemberFeedback({ supabase }) {
  const [rows, setRows] = useState(null);
  const [problem, setProblem] = useState('');
  const [savingId, setSavingId] = useState('');

  useEffect(() => {
    let active = true;
    void supabase.from('app_feedback')
      .select(`${FEEDBACK_COLUMNS},app_version,platform,author:profiles(username)`)
      .order('created_at', { ascending: false }).limit(40)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setProblem(userError('Could not load member feedback.', error));
        setRows(data || []);
      });
    return () => { active = false; };
  }, [supabase]);

  const setStatus = async (id, status) => {
    setSavingId(id);
    const { error } = await supabase.from('app_feedback').update({ status }).eq('id', id);
    setSavingId('');
    if (error) {
      setProblem(userError('Could not change the status.', error));
      return;
    }
    setProblem('');
    setRows((current) => current.map((row) => (row.id === id ? { ...row, status } : row)));
  };

  const fresh = (rows || []).filter((row) => row.status === 'new').length;
  return (
    <Card id="admin" title="Member feedback">
      <p className="mt-1 text-xs text-cp-sub">Only admins see this. {rows ? `${fresh} new of the latest ${rows.length}.` : <span role="status" aria-label="Loading" className="cp-skeleton inline-block h-3 w-28 rounded-full align-middle" />}</p>
      {problem && <p role="alert" className="mt-2 text-xs text-cp-danger">{problem}</p>}
      {rows && rows.length === 0 && !problem && <p className="mt-3 text-xs text-cp-faint">No feedback yet.</p>}
      <ul data-admin-feedback="" className="mt-3 space-y-3">
        {(rows || []).map((row) => (
          <li key={row.id} className="rounded-xl bg-white/[0.03] p-3 text-xs">
            <span className="flex items-center justify-between gap-2 text-cp-sub">
              <span className="min-w-0 truncate">{CATEGORY_LABEL[row.category]} · {row.author?.username || 'Member'} · {row.screen || 'Other'} · {dayLabel(row.created_at)}</span>
              <StatusChip status={row.status} />
            </span>
            <span className="mt-1 block whitespace-pre-line text-cp-ink">{row.message}</span>
            <span className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-cp-faint">{[row.platform, row.app_version].filter(Boolean).join(' · ')}</span>
              <select
                aria-label="Status"
                value={row.status}
                disabled={savingId === row.id}
                onChange={(event) => void setStatus(row.id, event.target.value)}
                className="cp-input h-9 rounded-lg px-2 text-xs"
              >
                {Object.entries(STATUS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function SupportFeedbackScreen({
  supabase, currentUser, isAdmin = false, screenContext = '', focusSection = '', onClose,
  onVerify, onOpenInfoPage, onOpenSettingsPage, onOpenLegal
}) {
  const userId = currentUser?.id || '';
  const [verification, setVerification] = useState('');
  const scrollRef = useRef(null);

  // Opened from one of the drawer's rows: start at that section.
  useEffect(() => {
    if (!focusSection) return undefined;
    const frame = window.requestAnimationFrame(() => {
      scrollRef.current?.querySelector(`[data-support-section="${focusSection}"]`)?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusSection]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    loadVerificationStatus(supabase, userId)
      .then((status) => { if (active) setVerification(status); })
      .catch(() => {});
    return () => { active = false; };
  }, [supabase, userId]);

  const verifyChip = verification === 'verified'
    ? <span className="flex shrink-0 items-center gap-1 rounded-full bg-[#2563EB]/[0.14] px-2 py-0.5 text-[11px] font-semibold text-cp-link-soft"><BadgeCheck size={12} aria-hidden />Verified</span>
    : verification === 'pending'
      ? <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-500/[0.14] px-2 py-0.5 text-[11px] font-semibold text-amber-300"><Clock3 size={12} aria-hidden />In review</span>
      : null;

  return (
    <DrawerScreen title="Support and feedback" subtitle="Help with trips, ID checks and the app" onClose={onClose}>
      <div ref={scrollRef} className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-0" data-support-screen="" data-support-focus={focusSection || undefined}>
        <Card id="trips" title="Trip and verification help">
          <ul className="mt-1 divide-y divide-white/[0.06]">
            <Row id="verify" icon={ShieldCheck} title="ID verification" detail={VERIFY_DETAIL[verification] || 'Check your status or verify your government ID.'} trailing={verifyChip} onClick={onVerify} />
            <JoinHelp />
            <Row id="check-in" icon={ShieldAlert} title="Safety check-in" detail="Daily check-ins on a trip and your emergency contact." onClick={() => onOpenSettingsPage('safety')} />
          </ul>
        </Card>

        <Card id="feedback" title="Bugs and suggestions">
          <FeedbackForm supabase={supabase} userId={userId} initialScreen={SCREEN_FOR_TAB[screenContext] || ''} />
        </Card>

        <Card id="safety" title="Safety and privacy">
          <ul className="mt-1 divide-y divide-white/[0.06]">
            <Row id="privacy-policy" icon={Lock} title="Privacy Policy" detail="What we collect, why, and your choices." onClick={() => onOpenLegal('privacy')} />
            <Row id="safety-tools" icon={ShieldCheck} title="Emergency and trip safety" detail="Emergency contact, check-ins and live location." onClick={() => onOpenSettingsPage('safety')} />
            <Row id="mute-block" icon={UserX} title="Mute and block" detail="People and chats you’ve muted or blocked." onClick={() => onOpenSettingsPage('mute-block')} />
            <Row id="reports" icon={Flag} title="Report history" detail="Reports you’ve made and where they are." onClick={() => onOpenSettingsPage('reports')} />
          </ul>
        </Card>

        <Card id="help" title="Help Centre">
          <ul className="mt-1 divide-y divide-white/[0.06]">
            <Row id="help-centre" icon={CircleHelp} title="Help Centre" detail="Answers, reports and policies." onClick={() => onOpenInfoPage('help')} />
            <Row id="safety-centre" icon={LifeBuoy} title="Safety Centre" detail="Your safety tools and travel tips." onClick={() => onOpenInfoPage('safety')} />
            <Row id="terms" icon={FileText} title="Terms of Service" detail="The rules for using Caspian Pal." onClick={() => onOpenLegal('terms')} />
            <Row id="guidelines" icon={BookOpen} title="Community guidelines" detail="How travellers look out for each other." onClick={() => onOpenLegal('guidelines')} />
            <Row id="contact" icon={Headset} title="Contact support" detail="Call, chat or message the team." onClick={() => onOpenInfoPage('contact')} />
          </ul>
        </Card>

        {isAdmin && <MemberFeedback supabase={supabase} />}
      </div>
    </DrawerScreen>
  );
}
