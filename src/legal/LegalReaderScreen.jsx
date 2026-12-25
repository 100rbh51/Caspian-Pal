import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronRight, Clock3, Code2, Coins, FileText, ListOrdered, Lock, Mail, Phone } from 'lucide-react';
import DrawerScreen from '../drawer/DrawerScreen';
import { SUPPORT_EMAIL, SUPPORT_PHONE_TEL } from '../supportContact';
import { LEGAL_DOCS, LEGAL_UPDATED, OTHER_LEGAL } from './legalDocs';

const OTHER = { terms: 'privacy', privacy: 'terms' };
const OTHER_ICONS = { guidelines: BookOpen, 'creator-terms': Coins, retention: Clock3, 'open-source': Code2 };
const OTHER_DETAILS = {
  guidelines: 'How travellers look out for each other.',
  'creator-terms': 'How Reels earn Caspian Coins and how withdrawals work.',
  retention: 'How long we keep your information.',
  'open-source': 'The software and map data we build on.'
};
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

function DocRow({ id, icon: Icon, title, detail = '', onClick, switchTo = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-legal-open={switchTo ? undefined : id}
      data-legal-switch={switchTo || undefined}
      className="flex min-h-[56px] w-full items-center gap-3 py-3 text-left transition active:opacity-70"
    >
      <Icon size={19} aria-hidden className="shrink-0 text-cp-link-soft" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-cp-ink">{title}</span>
        {detail && <span className="mt-0.5 block text-[12.5px] text-cp-sub">{detail}</span>}
      </span>
      <ChevronRight size={17} aria-hidden className="shrink-0 text-cp-faint" />
    </button>
  );
}

/** Other legal: the community guidelines, data retention and open-source notices. */
function OtherLegalIndex({ onOpenDoc, onClose }) {
  return (
    <DrawerScreen title="Other legal" subtitle={`Last updated ${LEGAL_UPDATED}`} label="Other legal" onClose={onClose}>
      <div data-legal-reader="other" className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1.5rem+var(--cp-safe-bottom))] pt-2">
        <div className="divide-y divide-white/[0.06]">
          {OTHER_LEGAL.map((id) => (
            <DocRow key={id} id={id} icon={OTHER_ICONS[id] || FileText} title={LEGAL_DOCS[id].title} detail={OTHER_DETAILS[id]} onClick={() => onOpenDoc(id)} />
          ))}
        </div>
      </div>
    </DrawerScreen>
  );
}

/**
 * A legal document as a full-screen page inside the app: the Terms of Service, the Privacy Policy,
 * or one of Other legal ('other' is their list). Back and Android back close it; `section` opens it
 * at one section (the ID check opens the policy at "Your government ID").
 */
export default function LegalReaderScreen({ doc: docId, section = '', onClose, onSwitchDoc = null }) {
  const scrollRef = useRef(null);
  const [contentsOpen, setContentsOpen] = useState(false);
  const doc = LEGAL_DOCS[docId] || LEGAL_DOCS.terms;
  const other = LEGAL_DOCS[OTHER[doc.id]] || null;
  const anchor = (id) => `legal-${doc.id}-${id}`;

  // Opened at a section: move there once the page is laid out.
  useEffect(() => {
    if (!section || docId === 'other') return undefined;
    const frame = window.requestAnimationFrame(() => {
      scrollRef.current?.querySelector(`#legal-${doc.id}-${section}`)?.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [doc.id, docId, section]);

  if (docId === 'other') return <OtherLegalIndex onOpenDoc={(id) => onSwitchDoc?.(id)} onClose={onClose} />;

  const jumpTo = (id) => {
    const target = scrollRef.current?.querySelector(`#${anchor(id)}`);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    target.querySelector('h2')?.focus({ preventScroll: true });
  };

  return (
    <DrawerScreen title={doc.title} subtitle={`Last updated ${LEGAL_UPDATED}`} label={doc.title} onClose={onClose}>
      <div ref={scrollRef} data-legal-reader={doc.id} className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <article className="px-4 pb-[calc(1.5rem+var(--cp-safe-bottom))] pt-4">
          <p className={paragraph}>{doc.intro}</p>

          {doc.summary.length > 0 && (
            <section aria-labelledby={anchor('short')} className="mt-5">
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
          )}

          {doc.sections.length > 3 && (
            <nav aria-label="On this page" className="mt-5 border-y border-white/[0.06]">
              <button
                type="button"
                aria-expanded={contentsOpen}
                aria-controls={anchor('contents')}
                onClick={() => setContentsOpen((open) => !open)}
                data-legal-contents=""
                className="flex h-12 w-full items-center gap-2.5 text-left text-sm font-semibold text-cp-ink transition active:opacity-70"
              >
                <ListOrdered size={16} aria-hidden className="shrink-0 text-cp-link-soft" />
                <span className="min-w-0 flex-1">On this page <span className="font-normal text-cp-sub">· {doc.sections.length} sections</span></span>
                <ChevronDown size={17} aria-hidden className={`shrink-0 text-cp-faint transition-transform duration-200 ${contentsOpen ? 'rotate-180' : ''}`} />
              </button>
              {contentsOpen && (
                <ol id={anchor('contents')} className="m-0 list-none border-t border-white/[0.06] p-0 py-1">
                  {doc.sections.map((item, index) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => jumpTo(item.id)}
                        className="flex min-h-11 w-full items-center gap-3 py-2 text-left text-[13px] text-cp-ink-2 transition active:opacity-70"
                      >
                        <span className="w-5 shrink-0 text-right tabular-nums text-cp-sub">{index + 1}</span>
                        <span className="min-w-0">{item.heading}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </nav>
          )}

          {doc.sections.map((item, index) => (
            <section key={item.id} id={anchor(item.id)} aria-labelledby={`${anchor(item.id)}-title`} data-legal-section={item.id} className="mt-6 scroll-mt-3">
              <h2 id={`${anchor(item.id)}-title`} tabIndex={-1} className="text-[15px] font-bold leading-snug text-cp-ink outline-none">
                <span className="mr-1.5 tabular-nums text-cp-link-soft">{index + 1}.</span>{item.heading}
              </h2>
              {item.blocks.map((block, blockIndex) => <Block key={blockIndex} block={block} />)}
            </section>
          ))}

          <section aria-labelledby={anchor('questions')} className="mt-8 border-t border-white/[0.06] pt-5">
            <h2 id={anchor('questions')} className="text-sm font-bold text-cp-ink">Questions about {doc.noun}?</h2>
            <p className="mt-1 text-xs leading-relaxed text-cp-sub">Our team can help with privacy, safety and account questions.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={SUPPORT_PHONE_TEL} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/[0.05] text-[13px] font-semibold text-cp-ink transition active:scale-[0.98]"><Phone size={15} aria-hidden />Call us</a>
              <a href={`mailto:${SUPPORT_EMAIL}`} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/[0.05] text-[13px] font-semibold text-cp-ink transition active:scale-[0.98]"><Mail size={15} aria-hidden />Email us</a>
            </div>
          </section>

          {onSwitchDoc && other && (
            <div className="mt-4 border-t border-white/[0.06]">
              <DocRow id={other.id} switchTo={other.id} icon={other.id === 'privacy' ? Lock : FileText} title={`Read the ${other.title}`} onClick={() => onSwitchDoc(other.id)} />
            </div>
          )}
        </article>
      </div>
    </DrawerScreen>
  );
}
