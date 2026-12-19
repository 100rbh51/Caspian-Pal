// Tailwind class recipes for the Caspian dark theme (see the tokens in index.css).
// Canvas #07090E · elevated surface #10141D · inputs #161B26 · hairline white/7% · amber accent.
export const ui = {
  page: 'cp-ambient text-[#F3F4F6]',
  card: 'cp-surface rounded-2xl',
  cardFlat: 'cp-surface-flat rounded-2xl',
  muted: 'text-[#9CA3AF]',
  label: 'block text-xs font-semibold text-[#9CA3AF]',
  input: 'cp-input h-11 w-full rounded-xl px-3 text-sm',
  textarea: 'cp-input w-full resize-none rounded-xl p-3 text-sm',
  primary: 'cp-cta-glow inline-flex items-center justify-center gap-2 rounded-xl bg-[#F59E0B] font-bold text-[#07090E] transition duration-150 hover:bg-[#FBBF24] active:scale-[0.97] disabled:opacity-40 disabled:shadow-none',
  secondary: 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-[#161B26] font-semibold text-[#F3F4F6] transition duration-150 hover:border-white/[0.16] hover:bg-[#1A2030] active:scale-[0.97] disabled:opacity-40',
  danger: 'inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 font-semibold text-rose-300 transition duration-150 hover:bg-rose-500/15 active:scale-[0.97] disabled:opacity-40'
};
