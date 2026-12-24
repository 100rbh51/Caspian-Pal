import React, { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useBackLayer } from './backStack';
import { EMOJI_CATEGORIES, searchEmoji } from './emojiCatalog';

const MODES = [
  { id: 'react', label: 'Send as reaction' },
  { id: 'insert', label: 'Add to reply' }
];

/**
 * Every emoji for a story, in groups with search, shown just above the reply box. "Send as
 * reaction" sends the emoji at once; "Add to reply" types it into the reply where the cursor was.
 * The story stays paused while this is open (App.jsx). Back, Escape or a tap on the story closes it.
 */
export default function StoryEmojiDrawer({ initialMode = 'react', busy = false, onReact, onInsert, onClose }) {
  const [mode, setMode] = useState(initialMode === 'insert' ? 'insert' : 'react');
  const [categoryKey, setCategoryKey] = useState(EMOJI_CATEGORIES[0].key);
  const [query, setQuery] = useState('');
  const gridRef = useRef(null);
  useBackLayer(true, onClose);

  const typed = query.trim();
  const results = useMemo(() => searchEmoji(typed), [typed]);
  const category = EMOJI_CATEGORIES.find((item) => item.key === categoryKey) || EMOJI_CATEGORIES[0];
  const shown = typed ? results : category.emojis;
  const pick = (emoji) => {
    if (mode === 'react') {
      if (!busy) onReact(emoji);
    } else {
      onInsert(emoji);
    }
  };
  const chooseCategory = (key) => {
    setCategoryKey(key);
    setQuery('');
    if (gridRef.current) gridRef.current.scrollTop = 0;
  };

  return (
    <section
      data-story-emoji-drawer=""
      aria-label="Emoji"
      className="cp-fade-in relative z-30 mb-2 flex h-[min(318px,46dvh)] min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-zinc-950/95 text-white shadow-[0_-8px_24px_rgba(0,0,0,0.5)]"
    >
      <div className="flex shrink-0 items-center gap-1.5 px-2 pt-2">
        <label className="relative flex min-w-0 flex-1 items-center">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-2.5 text-white/50" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value.slice(0, 40))}
            onKeyDown={(event) => {
              // Escape clears the search first; with nothing typed it closes the drawer (back stack).
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                setQuery('');
              }
            }}
            placeholder="Search emoji"
            aria-label="Search emoji"
            autoComplete="off"
            enterKeyHint="search"
            className="h-9 w-full min-w-0 rounded-full border border-white/[0.12] bg-white/[0.06] pl-8 pr-8 text-[13px] text-white placeholder:text-white/50 outline-none focus:border-[#2563EB]"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear emoji search" className="absolute right-1 flex h-7 w-7 items-center justify-center rounded-full text-white/70 cp-hit">
              <X size={14} aria-hidden />
            </button>
          )}
        </label>
        <button type="button" onClick={onClose} aria-label="Close emoji" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 cp-hit">
          <X size={18} aria-hidden />
        </button>
      </div>

      <div role="group" aria-label="When you tap an emoji" className="mx-2 mt-2 flex shrink-0 rounded-full bg-white/[0.06] p-0.5">
        {MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            data-emoji-mode={item.id}
            aria-pressed={mode === item.id}
            onClick={() => setMode(item.id)}
            className={`h-8 min-w-0 flex-1 truncate rounded-full px-2 text-xs font-semibold transition ${mode === item.id ? 'bg-[#2563EB] text-white' : 'text-white/75'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {!typed && (
        <div role="tablist" aria-label="Emoji groups" className="mt-1.5 grid shrink-0 grid-cols-7 border-b border-white/[0.08] px-1">
          {EMOJI_CATEGORIES.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              data-emoji-category={item.key}
              aria-selected={item.key === category.key}
              aria-label={item.label}
              onClick={() => chooseCategory(item.key)}
              className={`flex h-9 min-w-0 items-center justify-center border-b-2 text-lg leading-none transition ${item.key === category.key ? 'border-[#2563EB]' : 'border-transparent opacity-60'}`}
            >
              {item.icon}
            </button>
          ))}
        </div>
      )}

      <p data-emoji-heading="" className="shrink-0 px-3 pb-1 pt-2 text-[11px] font-semibold text-white/60">
        {typed ? (results.length ? `Results for “${typed}”` : 'Results') : category.label}
      </p>
      <div ref={gridRef} role={typed ? 'region' : 'tabpanel'} aria-label={typed ? 'Search results' : category.label} className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-2">
        {shown.length ? (
          <div className="grid grid-cols-8 gap-0.5">
            {shown.map(({ emoji, words }) => (
              <button
                key={emoji}
                type="button"
                data-emoji={emoji}
                aria-label={mode === 'react' ? `React ${emoji}` : `Add ${emoji} to reply`}
                title={words}
                disabled={mode === 'react' && busy}
                onClick={() => pick(emoji)}
                className="flex aspect-square min-w-0 items-center justify-center rounded-xl text-[22px] leading-none transition-transform active:scale-90 hover:bg-white/10 disabled:opacity-50"
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : (
          <p className="px-3 py-6 text-center text-sm text-white/65">No emoji found. Try a word like heart, train or chai.</p>
        )}
      </div>
    </section>
  );
}
