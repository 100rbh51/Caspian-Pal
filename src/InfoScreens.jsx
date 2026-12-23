import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, BadgeCheck, CheckCircle2, Compass, Flag, Headset, HeartHandshake,
  Phone, ShieldCheck, Users
} from 'lucide-react';
import MessagesIcon from './MessagesIcon';
import { mergeClasses, ui } from './travelTheme';
import { isMissingSchemaError } from './tripUtils';
import { userError } from './userMessages';

export const SUPPORT_PHONE_DISPLAY = '+91 6391801434';
export const SUPPORT_PHONE_TEL = 'tel:+916391801434';
// Opens a chat with the support team in the phone's chat app.
export const SUPPORT_CHAT_URL = 'https://wa.me/916391801434?text=Hi%20Caspian%20team%2C%20I%20need%20guidance%20regarding...';

const SUPPORT_CATEGORIES = ['Trip guidance', 'Safety concern', 'Bug or problem', 'Feedback', 'Other'];
const TITLES = { help: 'Help and safety', about: 'About Us', contact: 'Contact Us' };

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

function ContactPage({ supabase, currentUser, initialTopic = '' }) {
  const [category, setCategory] = useState(SUPPORT_CATEGORIES.includes(initialTopic) ? initialTopic : 'Trip guidance');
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
        ? 'In-app messages are not set up on the server yet. Please call us or use Chat with us.'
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
                {SUPPORT_CATEGORIES.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </label>
            <label className={ui.label}>Your message
              <textarea rows={4} maxLength={2000} value={message} onChange={(event) => { setMessage(event.target.value); setError(''); }} placeholder="Tell us about your trip plan, a problem or an idea…" className={`${ui.textarea} mt-1`} />
            </label>
            {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
            <button type="submit" disabled={busy} className={`${ui.primary} h-11 w-full text-sm`}>{busy ? 'Sending…' : 'Send message'}</button>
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
      </Card>
    </div>
  );
}

function HelpPage({ onOpenPage }) {
  const tips = [
    [Users, 'Meet in public first', 'Meet companions at a café, bus stand or hostel lobby before the trip. Never share your home address in chat.'],
    [BadgeCheck, 'Prefer verified travellers', 'Look for the blue verified badge. Hosts can accept join requests from verified members only.'],
    [MessagesIcon, 'Keep plans in the trip chat', 'Payments, pickup points and changes should stay in the trip group chat so everyone sees them.'],
    [ShieldCheck, 'Share your plan with family', 'Add an emergency contact and turn on Safety check-in in Settings and privacy → Privacy and safety → Emergency & trip safety.'],
    [AlertTriangle, 'Trust your instincts', 'If something feels wrong, leave the trip, block the person and report them. In danger, call 112.']
  ];
  const faqs = [
    ['How do I find travel companions?', 'Open Explore, filter by destination, dates and budget, then send a join request with a short intro.'],
    ['What is a CP-TRIP ID?', 'Every trip gets a unique ID like CP-TRIP-001. Search it to find that exact trip.'],
    ['How do I get verified?', 'Settings and privacy → Security and access → Security → Request verification. It’s free, and our team reviews every request by hand.'],
    ['Does Caspian track my live location?', 'No. Location sharing is off by default and the Journey Tracker moves only when the host updates a stage.']
  ];
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck size={17} className="text-cp-link" />Travel safety basics</h2>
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
        <p className="mt-1 text-xs leading-relaxed text-cp-sub">Open the traveller’s profile or the trip and tap Report. Your reports are private and listed in Settings and privacy → Privacy and safety → Report history.</p>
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
      <Card>
        <h2 className="text-sm font-bold">Still need help?</h2>
        <p className="mt-1 text-xs text-cp-sub">Talk to the team on {SUPPORT_PHONE_DISPLAY}.</p>
        <div className="mt-3"><SupportActions /></div>
        <button type="button" onClick={() => onOpenPage('contact')} className="mt-3 w-full text-center text-xs font-semibold text-cp-link">Write to us in the app</button>
      </Card>
    </div>
  );
}

function AboutPage({ onOpenPage }) {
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
          <li>• Safety first: verification, reports and private safety settings.</li>
          <li>• Real trips with clear dates, budgets and a shared Journey Tracker.</li>
          <li>• No live location tracking. You decide what to share.</li>
        </ul>
      </Card>
      <button type="button" onClick={() => onOpenPage('contact')} className={`${ui.secondary} h-11 w-full text-sm`}><Headset size={16} />Contact the team</button>
      <a href="https://caspianpal.me/privacy.html" target="_blank" rel="noreferrer" className="block text-center text-xs font-semibold text-cp-sub underline">Privacy Policy</a>
    </div>
  );
}

// Full-screen pages opened from the side drawer or Settings: 'help' | 'about' | 'contact'.
// `initialTopic` preselects a Contact topic, e.g. 'Bug or problem'.
export default function InfoScreen({ page, supabase, currentUser, onClose, onOpenPage, initialTopic = '' }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={TITLES[page]} className="absolute inset-0 z-[87] flex flex-col bg-cp-bg text-cp-ink">
      <header className="safe-top-header flex shrink-0 items-center gap-3 px-4 pb-3">
        <button type="button" aria-label="Back" onClick={onClose} className="rounded-full p-1 text-cp-ink"><ArrowLeft size={21} /></button>
        <h1 className="m-0 text-lg font-bold">{TITLES[page]}</h1>
      </header>
      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-1">
        {page === 'contact' && <ContactPage supabase={supabase} currentUser={currentUser} initialTopic={initialTopic} />}
        {page === 'help' && <HelpPage onOpenPage={onOpenPage} />}
        {page === 'about' && <AboutPage onOpenPage={onOpenPage} />}
      </div>
    </div>
  );
}
