// A quick message to support. The website has no inbox of its own, so this writes the email in the
// visitor's own email app; nothing is sent or stored by the site.
import React, { useState } from 'react';
import { Send } from 'lucide-react';

const field = 'w-full rounded-xl border border-[#DDE0E6] bg-white px-4 text-[16px] text-[#090D16] placeholder:text-[#6B7280] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25';

export default function ContactForm({ email }) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const send = (event) => {
    event.preventDefault();
    const subject = name.trim() ? `Message from ${name.trim()}` : 'Message from the website';
    window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message.trim())}`;
  };
  return (
    <form onSubmit={send} className="flex h-full flex-col gap-3" data-site-contact-form="">
      <label className="block text-[14px] font-semibold text-[#090D16]">
        Your name
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoComplete="name" className={`${field} mt-1.5 h-12 font-normal`} />
      </label>
      <label className="flex flex-1 flex-col text-[14px] font-semibold text-[#090D16]">
        Message
        <textarea value={message} onChange={(event) => setMessage(event.target.value)} required maxLength={1500} rows={5} placeholder="Tell us what happened or what you need" className={`${field} mt-1.5 flex-1 resize-none py-3 font-normal`} />
      </label>
      <button type="submit" className="mt-1 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-6 text-[15px] font-semibold text-white hover:bg-[#1D4ED8]">
        Open in your email app <Send size={16} aria-hidden />
      </button>
      <p className="m-0 text-[12.5px] leading-relaxed text-[#5B616D]">This writes an email to {email}. You send it yourself.</p>
    </form>
  );
}
