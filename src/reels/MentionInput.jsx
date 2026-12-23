import React, { useEffect, useRef, useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { activeMention, fetchMentionSuggestions, insertMention } from './reelsApi';
import { Avatar } from './ReelTiles';

/**
 * A text field (a textarea with `multiline`) that suggests members while you type @name: people
 * you follow first, then your followers, then everyone else whose name starts that way. Arrow keys
 * move through the list, Enter picks and Escape closes it. The list sits above the field
 * (`placement="above"`, for bars at the bottom of the screen) or below it.
 * `onChange` gets the new text.
 */
export default function MentionInput({
  value, onChange, userId, multiline = false, placement = 'below', inputRef = null, onKeyDown, maxLength, ...rest
}) {
  const ownRef = useRef(null);
  const ref = inputRef || ownRef;
  const [caret, setCaret] = useState(null);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState('');
  const [found, setFound] = useState({ key: '', people: [] });
  const [highlight, setHighlight] = useState(0);

  const mention = focused && caret != null ? activeMention(value, caret) : null;
  const query = mention ? mention.query.toLowerCase() : null;
  const mentionKey = mention ? `${mention.start}:${query}` : '';
  const people = query !== null && found.key === query ? found.people : [];
  const open = people.length > 0 && mentionKey !== dismissed;
  const active = Math.min(highlight, Math.max(people.length - 1, 0));

  useEffect(() => {
    if (query === null || !userId) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchMentionSuggestions(query, userId).then((result) => {
        if (cancelled) return;
        setFound({ key: query, people: result.people });
        setHighlight(0);
      });
    }, query ? 120 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, userId]);

  const track = (event) => setCaret(event.target.selectionStart ?? event.target.value.length);

  const pick = (person) => {
    if (!mention || !person?.username) return;
    const next = insertMention(value, mention, caret, person.username);
    const text = maxLength ? next.text.slice(0, maxLength) : next.text;
    onChange(text);
    setCaret(Math.min(next.caret, text.length));
    window.requestAnimationFrame(() => {
      const node = ref.current;
      if (!node) return;
      node.focus();
      node.setSelectionRange(Math.min(next.caret, text.length), Math.min(next.caret, text.length));
    });
  };

  const keyDown = (event) => {
    if (open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setHighlight((active + step + people.length) % people.length);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        pick(people[active]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setDismissed(mentionKey);
        return;
      }
    }
    onKeyDown?.(event);
  };

  const fieldProps = {
    ...rest,
    ref,
    value,
    maxLength,
    onChange: (event) => {
      onChange(event.target.value);
      track(event);
    },
    onSelect: track,
    onKeyDown: keyDown,
    onFocus: (event) => {
      setFocused(true);
      track(event);
    },
    'aria-expanded': open,
    'aria-autocomplete': 'list'
  };

  const list = open && (
    <div
      role="group"
      aria-label="Suggested members"
      className={`max-h-56 overflow-y-auto rounded-xl border border-white/[0.08] bg-cp-raised p-1 shadow-[0_8px_24px_rgba(0,0,0,0.35)] ${placement === 'above' ? 'mb-2' : 'mt-2'}`}
    >
      {people.map((person, index) => (
        <button
          key={person.id}
          type="button"
          aria-label={`Mention ${person.username}`}
          aria-current={index === active ? 'true' : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => pick(person)}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors ${index === active ? 'bg-white/[0.08]' : 'active:bg-white/[0.06]'}`}
        >
          <Avatar person={person} className="h-8 w-8 text-xs" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-sm font-semibold text-cp-ink">
              <span className="truncate">{person.username}</span>
              {person.is_verified && <BadgeCheck size={14} className="shrink-0 text-cp-link" aria-label="Verified" />}
            </span>
            {person.full_name && <span className="block truncate text-xs text-cp-sub">{person.full_name}</span>}
          </span>
        </button>
      ))}
    </div>
  );

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {placement === 'above' && list}
      {multiline ? <textarea {...fieldProps} /> : <input {...fieldProps} />}
      {placement !== 'above' && list}
    </div>
  );
}
