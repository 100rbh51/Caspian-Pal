// Tailwind class recipes for the Caspian dark theme (see the tokens in index.css).
// Canvas #0A0A0A · elevated surface #121212 · inputs #171717 · hairline white/8% · royal blue accent.
export const ui = {
  page: 'cp-ambient text-[#F3F4F6]',
  card: 'cp-surface rounded-2xl',
  cardFlat: 'cp-surface-flat rounded-2xl',
  muted: 'text-[#9CA3AF]',
  label: 'block text-xs font-semibold text-[#9CA3AF]',
  input: 'cp-input h-11 w-full rounded-xl px-3 text-sm',
  textarea: 'cp-input w-full resize-none rounded-xl p-3 text-sm',
  primary: 'cp-cta-glow inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] font-bold text-white transition duration-150 hover:bg-[#3B82F6] active:scale-[0.97] disabled:opacity-40 disabled:shadow-none',
  secondary: 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#171717] font-semibold text-[#F3F4F6] transition duration-150 hover:border-white/[0.16] hover:bg-[#1E1E1E] active:scale-[0.97] disabled:opacity-40',
  danger: 'inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 font-semibold text-rose-300 transition duration-150 hover:bg-rose-500/15 active:scale-[0.97] disabled:opacity-40'
};

// When two utilities set the same thing, Tailwind doesn't promise which one wins. Components that
// accept extra classes therefore drop a default once the caller sets the same kind of value
// (e.g. className="py-8" replaces the default py-12), so the caller's choice always applies.
const CLASS_GROUPS = [
  ['py', /^py-/],
  ['bg', /^bg-(\[#|white|black|zinc|slate|rose|emerald|sky|violet|transparent)/],
  ['text-size', /^text-(xs|sm|base|lg|\d?xl|\[\d)/],
  ['rounded', /^rounded(-(none|sm|md|lg|xl|2xl|3xl|full))?$/],
  ['border-color', /^border-(\[#|white|black|zinc|slate|rose|emerald|sky)/]
];
const classGroup = (name) => CLASS_GROUPS.find(([, pattern]) => pattern.test(name))?.[0];
export const mergeClasses = (base, extra = '') => {
  const extras = String(extra).split(/\s+/).filter(Boolean);
  const overridden = new Set(extras.map(classGroup).filter(Boolean));
  return [...base.split(/\s+/).filter((name) => name && !overridden.has(classGroup(name))), ...extras].join(' ');
};
