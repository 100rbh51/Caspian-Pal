// Tailwind class recipes for the Caspian theme (see the tokens in index.css). The cp-* colours follow
// Dark or Light mode: canvas cp-bg, surface cp-card, inputs cp-input, ink cp-ink, royal blue accent.
export const ui = {
  page: 'cp-ambient text-cp-ink',
  // A grouped panel: a faint fill, no outline (inside sheets and detail pages; lists run edge to edge).
  card: 'rounded-2xl bg-white/[0.045]',
  cardFlat: 'rounded-2xl bg-white/[0.045]',
  muted: 'text-cp-sub',
  label: 'block text-xs font-semibold text-cp-sub',
  input: 'cp-input h-11 w-full rounded-xl px-3 text-sm',
  textarea: 'cp-input w-full resize-none rounded-xl p-3 text-sm',
  primary: 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] font-bold text-white transition duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:opacity-40',
  secondary: 'inline-flex items-center justify-center gap-2 rounded-xl bg-cp-raised font-semibold text-cp-ink transition duration-150 hover:bg-white/[0.12] active:scale-[0.97] disabled:opacity-40',
  danger: 'inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500/10 font-semibold text-rose-300 transition duration-150 hover:bg-rose-500/15 active:scale-[0.97] disabled:opacity-40'
};

// When two utilities set the same thing, Tailwind doesn't promise which one wins. Components that
// accept extra classes therefore drop a default once the caller sets the same kind of value
// (e.g. className="py-8" replaces the default py-12), so the caller's choice always applies.
const CLASS_GROUPS = [
  ['py', /^py-/],
  ['bg', /^bg-(\[#|cp-|white|black|zinc|slate|rose|emerald|sky|violet|transparent)/],
  ['text-size', /^text-(xs|sm|base|lg|\d?xl|\[\d)/],
  ['rounded', /^rounded(-(none|sm|md|lg|xl|2xl|3xl|full))?$/],
  ['border-color', /^border-(\[#|cp-|white|black|zinc|slate|rose|emerald|sky)/]
];
const classGroup = (name) => CLASS_GROUPS.find(([, pattern]) => pattern.test(name))?.[0];
export const mergeClasses = (base, extra = '') => {
  const extras = String(extra).split(/\s+/).filter(Boolean);
  const overridden = new Set(extras.map(classGroup).filter(Boolean));
  return [...base.split(/\s+/).filter((name) => name && !overridden.has(classGroup(name))), ...extras].join(' ');
};
