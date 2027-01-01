// A message to support. It is saved through caspian_website_message(); if that cannot be reached,
// the visitor's own email app opens with the message written, and the form says so. "Sent" is only
// ever shown after the database has taken it.
import React, { useState } from 'react';
import { ArrowRight, Check, Mail } from 'lucide-react';

const URL_BASE = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const TOPICS = ['Trip & Booking Help', 'ID Verification', 'Safety Concern', 'Feedback'];
const field = 'w-full rounded-xl border border-[#DDE0E6] bg-white px-4 text-[16px] font-normal text-[#090D16] placeholder:text-[#6B7280] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25';
const label = 'text-[14px] font-semibold text-[#090D16]';

export default function ContactForm({ email }) {
  const [form, setForm] = useState({ name: '', from: '', topic: TOPICS[0], message: '' });
  const [state, setState] = useState('idle'); // idle, sending, sent, mail
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const mailto = `mailto:${email}?subject=${encodeURIComponent(`${form.topic}: message from ${form.name.trim() || 'the website'}`)}&body=${encodeURIComponent(form.message.trim())}`;

  const send = async (event) => {
    event.preventDefault();
    setState('sending');
    setError('');
    let response = null;
    try {
      response = await fetch(`${URL_BASE}/rest/v1/rpc/caspian_website_message`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_name: form.name, p_email: form.from, p_topic: form.topic, p_message: form.message }) });
    } catch { /* Offline or not configured: fall through to email. */ }
    if (response?.ok) { setState('sent'); return; }
    // The database's own reason (a bad field or too many messages) is worth showing as it is.
    const reason = response ? await response.json().catch(() => null) : null;
    if (reason?.code === '22023') { setError(reason.message); setState('idle'); return; }
    setState('mail');
    window.location.href = mailto;
  };

  if (state === 'sent' || state === 'mail') {
    return (
      <div role="status" className="flex h-full flex-col items-center justify-center rounded-2xl border border-black/[0.07] bg-[#FAF9F6] p-8 text-center" data-site-contact-done={state}>
        <span aria-hidden className={`flex size-14 items-center justify-center rounded-full text-white ${state === 'sent' ? 'bg-[#16A34A]' : 'bg-[#2563EB]'}`}>{state === 'sent' ? <Check size={26} strokeWidth={3} /> : <Mail size={24} />}</span>
        <p className="cp-display m-0 mt-4 text-[22px] font-bold text-[#090D16]">{state === 'sent' ? 'Message sent' : 'Finish in your email app'}</p>
        <p className="m-0 mt-2 max-w-sm text-[15px] leading-relaxed text-[#4A4F5A]">{state === 'sent' ? `We will reply to ${form.from.trim()}.` : `This page could not send it. Your message is written out for ${email}: press send there.`}</p>
        {state === 'mail' && <a href={mailto} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#2563EB] px-6 text-[14.5px] font-semibold text-white hover:bg-[#1D4ED8]">Open email app again</a>}
        <button type="button" onClick={() => { if (state === 'sent') setForm((current) => ({ ...current, message: '' })); setState('idle'); }} className="mt-2 min-h-11 text-[14px] font-semibold text-[#2563EB] underline-offset-4 hover:underline">{state === 'sent' ? 'Write another' : 'Back to the form'}</button>
      </div>
    );
  }

  return (
    <form onSubmit={send} className="flex h-full flex-col gap-4" data-site-contact-form="">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Your name
          <input value={form.name} onChange={set('name')} required maxLength={80} autoComplete="name" className={`${field} mt-1.5 h-12`} />
        </label>
        <label className={label}>Your email
          <input type="email" value={form.from} onChange={set('from')} required maxLength={160} autoComplete="email" className={`${field} mt-1.5 h-12`} />
        </label>
      </div>
      <fieldset className="m-0 border-0 p-0">
        <legend className={`${label} p-0`}>Topic</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {TOPICS.map((topic) => (
            <button key={topic} type="button" aria-pressed={form.topic === topic} onClick={() => setForm((current) => ({ ...current, topic }))} className={`min-h-11 rounded-full px-4 text-[14px] font-semibold transition active:scale-95 ${form.topic === topic ? 'bg-[#090D16] text-white' : 'bg-[#F1F2F4] text-[#090D16] hover:bg-[#E5E7EB]'}`}>{topic}</button>
          ))}
        </div>
      </fieldset>
      <label className={`${label} flex flex-1 flex-col`}>Message
        <textarea value={form.message} onChange={set('message')} required maxLength={1500} rows={6} placeholder="Tell us what happened or what you need" className={`${field} mt-1.5 flex-1 resize-none py-3`} />
      </label>
      {error && <p role="alert" className="m-0 text-[14px] font-semibold text-[#B91C1C]">{error}</p>}
      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
        <button type="submit" disabled={state === 'sending'} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-8 text-[15px] font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60">
          {state === 'sending' ? 'Sending' : 'Send message'} <ArrowRight size={16} aria-hidden />
        </button>
        <a href={mailto} className="inline-flex min-h-11 items-center justify-center text-[14px] font-semibold text-[#5B616D] underline-offset-4 hover:underline">Or use your email app</a>
      </div>
    </form>
  );
}
