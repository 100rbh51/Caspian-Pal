import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, BadgeCheck, BookOpen, CheckCircle2, ChevronRight, Compass, FileText, Flag, Headset, HeartHandshake,
  Lock, MapPin, Navigation, Phone, ShieldCheck, UserX, Users
} from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { mergeClasses, ui } from './travelTheme';
import { isMissingSchemaError } from './tripUtils';
import { userError } from './userMessages';
import { StatusPill } from './travelUi';
import { fetchSafetySettings } from './safetyApi';
import { loadVerificationStatus } from './drawer/useDrawerStats';
import DrawerScreen from './drawer/DrawerScreen';
import { SUPPORT_CHAT_URL, SUPPORT_PHONE_DISPLAY, SUPPORT_PHONE_TEL } from './supportContact';


const SUPPORT_CATEGORIES = ['Trip guidance', 'Safety concern', 'Bug or problem', 'Feedback', 'Other'];
const PROBLEM_CATEGORIES = ['Bug or problem', 'Safety concern', 'Trip guidance', 'Other'];
const TITLES = { help: 'Help and safety', about: 'About Us', contact: 'Contact Us' };
const SUBTITLES = { help: 'Safety tools, guides and support', about: '', contact: 'Talk to the Caspian Pal team' };

const Card = ({ children, className = '' }) => (
  <section className={mergeClasses('rounded-2xl border border-white/[0.08] bg-cp-card p-4', className)}>{children}</section>
);

function SupportActions() {
  return (
    <div className="grid grid-cols-2 gap-2">
      <a href={SUPPORT_PHONE_TEL} className={`${ui.primary} h-12 text-sm`}><Phone size={17} />Call us</a>
      <a href={SUPPORT_CHAT_URL} target="_blank" rel="noreferrer" className={`${ui.secondary} h-12 text-sm`}><MessagesIcon size={17} className="text-emerald-400" />Chat with us</a>
    </div>
  );
}

// A message to the team (support_messages), with the last few sent and where each one is.
function SupportForm({ supabase, currentUser, categories = SUPPORT_CATEGORIES, initialTopic = '', placeholder = 'Tell us about your trip plan, a problem or an idea…', submitLabel = 'Send message' }) {
  const [category, setCategory] = useState(categories.includes(initialTopic) ? initialTopic : categories[0]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [history, setHistory] = useState([]);

  const userId = currentUser?.id || '';
  const loadHistory = useCallback(async () => {
    if (!userId) return;
    const { data, error: historyError } = await supabase.from('support_messages')
      .select('id,category,message,status,created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(5);
    if (!historyError) setHistory(data || []);
  }, [supabase, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadHistory(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadHistory]);

  const submit = async (event) => {
    event.preventDefault();
    const text = message.trim();
    if (busy || !currentUser?.id) return;
    if (text.length < 5) {
      setError('Write a few words so we know how to help.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: insertError } = await supabase.from('support_messages')
      .insert({ user_id: currentUser.id, category, message: text.slice(0, 2000) });
    setBusy(false);
    if (insertError) {
      setError(isMissingSchemaError(insertError)
        ? 'In-app messages are not set up on the server yet. Call us or use Chat with us.'
        : insertError.code === '22023'
          ? 'You’ve sent 10 messages today. If it’s urgent, call us or use Chat with us.'
          : userError('Could not send your message.', insertError));
      return;
    }
    setMessage('');
    setSent(true);
    void loadHistory();
  };

  return (
    <>
      {sent ? (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
          <span>Message sent. Our team usually replies within 24 hours.
            <button type="button" onClick={() => setSent(false)} className="ml-1 font-semibold text-cp-ink underline">Send another</button>
          </span>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <label className={ui.label}>Topic
            <select value={category} onChange={(event) => setCategory(event.target.value)} className={`${ui.input} mt-1`}>
              {categories.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label className={ui.label}>Your message
            <textarea rows={4} maxLength={2000} value={message} onChange={(event) => { setMessage(event.target.value); setError(''); }} placeholder={placeholder} className={`${ui.textarea} mt-1`} />
          </label>
          {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
          <button type="submit" disabled={busy} className={`${ui.primary} h-11 w-full text-sm`}>{busy ? 'Sending…' : submitLabel}</button>
        </form>
      )}
      {history.length > 0 && (
        <div className="mt-4 border-t border-white/[0.08] pt-3">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-cp-sub">Your recent messages</h3>
          <ul className="mt-2 space-y-2">
            {history.map((item) => (
              <li key={item.id} className="text-xs">
                <span className="flex items-center justify-between gap-2 text-cp-sub">
                  <span>{item.category} · {new Date(item.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                  <span className={item.status === 'resolved' ? 'text-emerald-300' : 'text-cp-link'}>{item.status === 'new' ? 'Received' : item.status === 'in_progress' ? 'In progress' : 'Resolved'}</span>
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

function ContactPage({ supabase, currentUser, initialTopic = '' }) {
  return (
    <div className="space-y-4">
      <Card className="border-[#2563EB]/40">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white"><Headset size={21} /></span>
          <div className="min-w-0">
            <h2 className="text-base font-bold leading-snug text-cp-ink">Need help with a trip?</h2>
            <p className="mt-0.5 text-sm text-cp-sub">Talk directly to the founder or the team.</p>
          </div>
        </div>
        <a href={SUPPORT_PHONE_TEL} className="mt-4 block rounded-xl border border-white/[0.08] bg-cp-bg px-4 py-3 text-center text-lg font-extrabold tracking-wide text-cp-link">
          {SUPPORT_PHONE_DISPLAY}
        </a>
        <div className="mt-3"><SupportActions /></div>
        <p className="mt-3 text-[11px] leading-relaxed text-cp-faint">Calls and chats open in your phone’s own apps. For emergencies, call 112.</p>
      </Card>

      <Card>
        <h2 className="text-sm font-bold">Prefer to write to us here?</h2>
        <p className="mt-0.5 text-xs text-cp-sub">Send a query or feedback from inside the app. We reply in a chat with you or in your Caspian messages.</p>
        <SupportForm supabase={supabase} currentUser={currentUser} initialTopic={initialTopic} />
      </Card>
    </div>
  );
}

const VERIFY_STATUS = {
  verified: ['Verified', 'good'],
  pending: ['In review', 'soft'],
  none: ['Not verified', 'neutral']
};

// One line of "Your safety": what it is, where it stands, and the one thing to do next.
function StatusRow({ icon: Icon, title, detail, pill, actionLabel = '', onAction = null }) {
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2563EB]/12 text-cp-link"><Icon size={17} aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-snug">{title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {pill}
          <span className="min-w-0 text-xs leading-snug text-cp-sub">{detail}</span>
        </span>
      </span>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className={`${ui.secondary} h-9 shrink-0 px-3 text-[12.5px] cp-hit`}>{actionLabel}</button>
      )}
    </li>
  );
}

function ShortcutRow({ icon: Icon, title, detail, onClick }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 py-3 text-left transition active:opacity-70">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink-2"><Icon size={17} aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-cp-sub">{detail}</span>
        </span>
        <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
      </button>
    </li>
  );
}

function HelpPage({ supabase, currentUser, onOpenPage, onOpenSettingsPage, onVerify, onOpenLegal }) {
  const userId = currentUser?.id || '';
  const [status, setStatus] = useState({ verification: '', safety: null, ready: false });

  useEffect(() => {
    if (!supabase || !userId) return undefined;
    let active = true;
    void Promise.allSettled([loadVerificationStatus(supabase, userId), fetchSafetySettings(supabase, userId)]).then(([verification, safety]) => {
      if (!active) return;
      setStatus({
        verification: verification.status === 'fulfilled' ? verification.value : '',
        safety: safety.status === 'fulfilled' && !safety.value.error ? safety.value.data : null,
        ready: true
      });
    });
    return () => { active = false; };
  }, [supabase, userId]);

  const verify = VERIFY_STATUS[status.verification];
  const contactName = status.safety?.emergency_contact_name?.trim() || '';
  const checkin = Boolean(status.safety?.safety_checkin);
  const loadingPill = <span aria-hidden className="cp-skeleton inline-block h-4 w-14 rounded-full" />;
  const openSettings = (page) => onOpenSettingsPage?.(page);

  const tips = [
    [Users, 'Meet in public first', 'Meet companions at a café, bus stand or hostel lobby before the trip. Never share your home address in chat.'],
    [BadgeCheck, 'Prefer verified travellers', 'Look for the blue verified badge. Hosting or joining a trip needs a government ID check.'],
    [MessagesIcon, 'Keep plans in the trip chat', 'Payments, pickup points and changes should stay in the trip group chat so everyone sees them.'],
    [HeartHandshake, 'Respect every traveller', 'No harassment, hate or pressure. Ask before you share someone’s photo and keep group money clear.'],
    [AlertTriangle, 'Trust your instincts', 'If something feels wrong, leave the trip, block the person and report them. In danger, call 112.']
  ];
  const guide = [
    ['Add an emergency contact', 'Set it in Travel preferences or in Emergency & trip safety. Only you can see it.'],
    ['Turn on Safety check-in', 'During a trip you’re on, Home asks once a day if you’re okay, with one tap to call your contact.'],
    ['Share live location on a trip', 'Open the trip and turn on Share live location with trip companions. Only the host and members see it.'],
    ['Know when it stops', 'Sharing works while Caspian Pal is open and stops when you turn it off, leave the trip or the trip ends.'],
    ['Find your group', 'On the trip’s route map, Open in Maps gives directions to where the group is now.']
  ];
  const faqs = [
    ['How do I find travel companions?', 'Open Explore, filter by destination, dates and budget, then send a join request with a short intro.'],
    ['What is a CP-TRIP ID?', 'Every trip gets a unique ID like CP-TRIP-001. Search it to find that exact trip.'],
    ['How do I get verified?', 'Tap Verify ID above, or go to Settings and privacy → Security. Add a government ID; our team checks it by hand and never shows your ID number to anyone. You need it to host or join trips.'],
    ['Does Caspian Pal track my live location?', 'Only when you choose. On a trip you can share your live location with the host and members. It works while the app is open and stops when you turn it off, leave or the trip ends.']
  ];

  return (
    <div className="space-y-4">
      <Card className="py-1.5">
        <h2 className="flex items-center gap-2 pt-2.5 text-sm font-bold"><ShieldCheck size={17} className="text-cp-link" />Your safety</h2>
        <ul className="m-0 list-none divide-y divide-white/[0.07] p-0" data-help-status="">
          <StatusRow
            icon={BadgeCheck}
            title="Government ID"
            detail={status.verification === 'verified' ? 'You can host and join trips.' : status.verification === 'pending' ? 'Our team is checking your ID.' : 'Needed to host or join trips.'}
            pill={!status.ready ? loadingPill : verify && <StatusPill tone={verify[1]}>{verify[0]}</StatusPill>}
            actionLabel={status.ready && status.verification !== 'verified' && status.verification !== 'pending' ? 'Verify ID' : ''}
            onAction={onVerify}
          />
          <StatusRow
            icon={Phone}
            title="Emergency contact"
            detail={!status.ready ? 'Checking' : contactName ? contactName : 'Not added yet'}
            pill={!status.ready ? loadingPill : <StatusPill tone={contactName ? 'good' : 'neutral'}>{contactName ? 'Added' : 'Not added'}</StatusPill>}
            actionLabel={status.ready ? (contactName ? 'Edit' : 'Add') : ''}
            onAction={() => openSettings('safety')}
          />
          <StatusRow
            icon={ShieldCheck}
            title="Safety check-in"
            detail="A daily check during trips you are on."
            pill={!status.ready ? loadingPill : <StatusPill tone={checkin ? 'good' : 'neutral'}>{checkin ? 'On' : 'Off'}</StatusPill>}
            actionLabel={status.ready && !checkin ? 'Turn on' : ''}
            onAction={() => openSettings('safety')}
          />
        </ul>
      </Card>

      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold"><Navigation size={16} className="text-cp-link" />Emergency contact and live location</h2>
        <ol className="m-0 mt-3 list-none space-y-3 p-0">
          {guide.map(([title, text], index) => (
            <li key={title} className="flex gap-3">
              <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-[11px] font-bold tabular-nums text-white">{index + 1}</span>
              <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="block text-xs leading-relaxed text-cp-sub">{text}</span></span>
            </li>
          ))}
        </ol>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => openSettings('safety')} className={`${ui.secondary} h-11 text-[13px]`}><MapPin size={15} aria-hidden />Trip safety</button>
          <a href="tel:112" className={`${ui.danger} h-11 text-[13px]`}><Phone size={15} aria-hidden />Call 112</a>
        </div>
      </Card>

      <Card className="py-1.5">
        <h2 className="pt-2.5 text-sm font-bold">Safety shortcuts</h2>
        <ul className="m-0 list-none divide-y divide-white/[0.07] p-0">
          <ShortcutRow icon={UserX} title="Blocked and muted accounts" detail="See who you blocked or muted and change it." onClick={() => openSettings('mute-block')} />
          <ShortcutRow icon={Flag} title="Report history" detail="Reports you sent and what happened." onClick={() => openSettings('reports')} />
          <ShortcutRow icon={BookOpen} title="Community safety guidelines" detail="The full rules for travellers and hosts." onClick={() => openSettings('guidelines')} />
        </ul>
      </Card>

      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold"><HeartHandshake size={16} className="text-cp-link" />Community safety guidelines</h2>
        <ul className="mt-3 space-y-3">
          {tips.map(([Icon, title, text]) => (
            <li key={title} className="flex gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cp-raised text-cp-link"><Icon size={16} /></span>
              <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs leading-relaxed text-cp-sub">{text}</span></span>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold"><Flag size={16} className="text-cp-link" />Report a problem</h2>
        <p className="mt-1 text-xs leading-relaxed text-cp-sub">Something not working, or a safety worry? Tell us here. To report a traveller, post or trip, open it and tap Report.</p>
        <SupportForm
          supabase={supabase}
          currentUser={currentUser}
          categories={PROBLEM_CATEGORIES}
          placeholder="What happened, and where in the app?"
          submitLabel="Send report"
        />
      </Card>

      <Card>
        <h2 className="text-sm font-bold">Common questions</h2>
        <dl className="mt-2 divide-y divide-white/[0.07]">
          {faqs.map(([question, answer]) => (
            <div key={question} className="py-2.5">
              <dt className="text-sm font-semibold">{question}</dt>
              <dd className="mt-0.5 text-xs leading-relaxed text-cp-sub">{answer}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {onOpenLegal && (
        <Card className="py-1.5">
          <h2 className="pt-2.5 text-sm font-bold">Policies</h2>
          <ul className="m-0 list-none divide-y divide-white/[0.07] p-0" data-help-policies="">
            <ShortcutRow icon={FileText} title="Terms of Service" detail="The rules for using Caspian Pal and its trips." onClick={() => onOpenLegal('terms')} />
            <ShortcutRow icon={Lock} title="Privacy Policy" detail="What we collect, your ID and live location." onClick={() => onOpenLegal('privacy')} />
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="text-sm font-bold">Still need help?</h2>
        <p className="mt-1 text-xs text-cp-sub">Talk to the team on {SUPPORT_PHONE_DISPLAY}.</p>
        <div className="mt-3"><SupportActions /></div>
        <button type="button" onClick={() => onOpenPage('contact')} className="mt-1 flex h-11 w-full items-center justify-center text-xs font-semibold text-cp-link">Write to us in the app</button>
      </Card>
    </div>
  );
}

function AboutPage({ onOpenPage, onOpenLegal }) {
  return (
    <div className="space-y-4">
      <Card className="text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#2563EB] text-lg font-black text-white">CP</span>
        <h2 className="mt-3 text-xl font-extrabold">Caspian</h2>
        <p className="mt-1 text-sm text-cp-sub">Find your travel people across India.</p>
      </Card>
      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold"><Compass size={16} className="text-cp-link" />Why we built it</h2>
        <p className="mt-2 text-sm leading-relaxed text-cp-ink/90">Lots of people want to explore India but can’t find anyone to travel with. Caspian helps you find people going to the same destination, on the same dates, within the same budget, so you can travel together and safely.</p>
        <p className="mt-2 text-sm leading-relaxed text-cp-sub">Start the trip as strangers, come home as friends.</p>
      </Card>
      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold"><HeartHandshake size={16} className="text-cp-link" />What we stand for</h2>
        <ul className="mt-2 space-y-1.5 text-sm text-cp-sub">
          <li>• Safety first: ID checks, reports and private safety settings.</li>
          <li>• Real trips with clear dates, budgets and a shared Journey Tracker.</li>
          <li>• Your location is yours. Live sharing is only on a trip, only when you turn it on.</li>
        </ul>
      </Card>
      <button type="button" onClick={() => onOpenPage('contact')} className={`${ui.secondary} h-11 w-full text-sm`}><Headset size={16} />Contact the team</button>
      {onOpenLegal && (
        <div className="flex items-center justify-center gap-1 text-xs font-semibold text-cp-sub" data-about-legal="">
          <button type="button" onClick={() => onOpenLegal('terms')} className="h-11 px-3 underline underline-offset-2">Terms of Service</button>
          <span aria-hidden>·</span>
          <button type="button" onClick={() => onOpenLegal('privacy')} className="h-11 px-3 underline underline-offset-2">Privacy Policy</button>
        </div>
      )}
    </div>
  );
}

// Full-screen pages opened from the side drawer or Settings: 'help' | 'about' | 'contact'.
// `initialTopic` preselects a Contact topic, e.g. 'Bug or problem'. Help links into Settings pages
// (onOpenSettingsPage) and the ID check (onVerify); Terms and Privacy open in the app's reader (onOpenLegal).
export default function InfoScreen({ page, supabase, currentUser, onClose, onOpenPage, initialTopic = '', onOpenSettingsPage = null, onVerify = null, onOpenLegal = null }) {
  return (
    <DrawerScreen title={TITLES[page]} subtitle={SUBTITLES[page] || ''} onClose={onClose}>
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-3 pb-10 pt-3" data-info-page={page}>
        {page === 'contact' && <ContactPage supabase={supabase} currentUser={currentUser} initialTopic={initialTopic} />}
        {page === 'help' && <HelpPage supabase={supabase} currentUser={currentUser} onOpenPage={onOpenPage} onOpenSettingsPage={onOpenSettingsPage} onVerify={onVerify} onOpenLegal={onOpenLegal} />}
        {page === 'about' && <AboutPage onOpenPage={onOpenPage} onOpenLegal={onOpenLegal} />}
      </div>
    </DrawerScreen>
  );
}
