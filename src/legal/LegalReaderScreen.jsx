import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, ExternalLink, FileText, ListOrdered, Lock, Mail, Phone } from 'lucide-react';
import DrawerScreen from '../drawer/DrawerScreen';
import { ui } from '../travelTheme';
import { SUPPORT_EMAIL, SUPPORT_PHONE_TEL } from '../supportContact';
import { LEGAL_DOCS, LEGAL_UPDATED } from './legalDocs';

const OTHER = { terms: 'privacy', privacy: 'terms' };
const paragraph = 'text-[13.5px] leading-relaxed text-cp-ink-2';

function Block({ block }) {
  if (typeof block === 'string') return <p className={`mt-2 ${paragraph}`}>{block}</p>;
  return (
    <ul className="mt-2 space-y-1.5">
      {block.list.map((item) => (
        <li key={item} className={`flex gap-2.5 ${paragraph}`}>
          <span aria-hidden className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#2563EB]/70" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The Terms of Service or the Privacy Policy as a full-screen page inside the app, from sign-in,
 * Settings, Help & safety, About or the ID check. Back and Android back close it; `section` opens it
 * at one section (the ID check opens the policy at "Your government ID").
 */
export default function LegalReaderScreen({ doc: docId, section = '', onClose, onSwitchDoc = null }) {
  const doc = LEGAL_DOCS[docId] || LEGAL_DOCS.terms;
  const other = LEGAL_DOCS[OTHER[doc.id]];
  const scrollRef = useRef(null);
  const [contentsOpen, setContentsOpen] = useState(false);
  const anchor = (id) => `legal-${doc.id}-${id}`;

  const jumpTo = (id) => {
    const target = scrollRef.current?.querySelector(`#${anchor(id)}`);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    target.querySelector('h2')?.focus({ preventScroll: true });
  };

  // Opened at a section: move there once the page is laid out.
  useEffect(() => {
    if (!section) return undefined;
    const frame = window.requestAnimationFrame(() => {
      scrollRef.current?.querySelector(`#legal-${doc.id}-${section}`)?.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [doc.id, section]);

  return (
    <DrawerScreen title={doc.title} subtitle={`Last updated ${LEGAL_UPDATED}`} label={doc.title} onClose={onClose}>
      <div ref={scrollRef} data-legal-reader={doc.id} className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <article className="px-4 pb-[calc(1.5rem+var(--cp-safe-bottom))] pt-4">
          <p className={paragraph}>{doc.intro}</p>

          <section aria-labelledby={anchor('short')} className="mt-4 rounded-2xl border border-[#2563EB]/25 bg-[#2563EB]/[0.07] p-4">
            <h2 id={anchor('short')} className="text-sm font-bold text-cp-ink">In short</h2>
            <ul className="mt-2 space-y-2">
              {doc.summary.map((point) => (
                <li key={point} className="flex gap-2 text-[13px] leading-relaxed text-cp-ink-2">
                  <Check size={15} strokeWidth={2.4} aria-hidden className="mt-0.5 shrink-0 text-cp-link-soft" />
                  <span className="min-w-0">{point}</span>
                </li>
              ))}
            </ul>
          </section>

          <nav aria-label="On this page" className="mt-3 rounded-2xl border border-white/[0.08] bg-cp-card">
            <button
              type="button"
              aria-expanded={contentsOpen}
              aria-controls={anchor('contents')}
              onClick={() => setContentsOpen((open) => !open)}
              data-legal-contents=""
              className="flex h-12 w-full items-center gap-2.5 rounded-2xl px-4 text-left text-sm font-semibold text-cp-ink transition active:bg-white/[0.04]"
            >
              <ListOrdered size={16} aria-hidden className="shrink-0 text-cp-link-soft" />
              <span className="min-w-0 flex-1">On this page <span className="font-normal text-cp-sub">· {doc.sections.length} sections</span></span>
              <ChevronDown size={17} aria-hidden className={`shrink-0 text-cp-faint transition-transform duration-200 ${contentsOpen ? 'rotate-180' : ''}`} />
            </button>
            {contentsOpen && (
              <ol id={anchor('contents')} className="m-0 list-none border-t border-white/[0.07] p-0 py-1">
                {doc.sections.map((item, index) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => jumpTo(item.id)}
                      className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-[13px] text-cp-ink-2 transition active:bg-white/[0.04]"
                    >
                      <span className="w-5 shrink-0 text-right tabular-nums text-cp-sub">{index + 1}</span>
                      <span className="min-w-0">{item.heading}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </nav>

          {doc.sections.map((item, index) => (
            <section key={item.id} id={anchor(item.id)} aria-labelledby={`${anchor(item.id)}-title`} data-legal-section={item.id} className="mt-6 scroll-mt-3">
              <h2 id={`${anchor(item.id)}-title`} tabIndex={-1} className="text-[15px] font-bold leading-snug text-cp-ink outline-none">
                <span className="mr-1.5 tabular-nums text-cp-link-soft">{index + 1}.</span>{item.heading}
              </h2>
              {item.blocks.map((block, blockIndex) => <Block key={blockIndex} block={block} />)}
            </section>
          ))}

          <section aria-labelledby={anchor('questions')} className="mt-8 rounded-2xl border border-white/[0.08] bg-cp-card p-4">
            <h2 id={anchor('questions')} className="text-sm font-bold text-cp-ink">Questions about {doc.noun}?</h2>
            <p className="mt-1 text-xs leading-relaxed text-cp-sub">Our team can help with privacy, safety and account questions.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={SUPPORT_PHONE_TEL} className={`${ui.secondary} h-11 text-[13px]`}><Phone size={15} aria-hidden />Call us</a>
              <a href={`mailto:${SUPPORT_EMAIL}`} className={`${ui.secondary} h-11 text-[13px]`}><Mail size={15} aria-hidden />Email us</a>
            </div>
          </section>

          {onSwitchDoc && (
            <button
              type="button"
              onClick={() => onSwitchDoc(other.id)}
              data-legal-switch={other.id}
              className="mt-3 flex h-12 w-full items-center gap-3 rounded-2xl border border-white/[0.08] bg-cp-card px-4 text-left text-sm font-semibold text-cp-ink transition active:bg-white/[0.04]"
            >
              {other.id === 'privacy' ? <Lock size={17} aria-hidden className="shrink-0 text-cp-link-soft" /> : <FileText size={17} aria-hidden className="shrink-0 text-cp-link-soft" />}
              <span className="min-w-0 flex-1 truncate">Read the {other.title}</span>
              <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
            </button>
          )}

          {/* For anyone who wants the web address; everything above is already the full text. */}
          <a
            href={doc.webUrl}
            target="_blank"
            rel="noreferrer"
            data-legal-web=""
            className="mx-auto mt-5 flex h-11 w-fit items-center gap-1.5 px-3 text-xs font-medium text-cp-sub underline-offset-2 hover:underline"
          >
            <ExternalLink size={13} aria-hidden />View on caspianpal.me
          </a>
        </article>
      </div>
    </DrawerScreen>
  );
}
