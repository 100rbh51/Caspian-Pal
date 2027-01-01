// Search 100+ travel topics or make your own. Topics live in the caption as #hashtags.
import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { ui } from '../travelTheme';
import { addTopic, findTopics, removeTopic, toTag, topicsIn } from '../topics';
import { CATEGORIES, categoryChoices } from '../reels/reelCategories';

const chip = 'cp-hit inline-flex h-8 max-w-full items-center gap-1 rounded-full px-3 text-[12.5px] font-semibold';

export default function TopicPicker({ caption, onCaption, maxLength = 2200, category = '', onCategory = null, keep = '' }) {
  const [text, setText] = useState('');
  const chosen = [...new Set(topicsIn(caption))];
  const typed = toTag(text);
  const taken = new Set(chosen.map((tag) => tag.toLowerCase()));
  const matches = findTopics(text, 10).filter((item) => !taken.has(item.tag.toLowerCase()));
  const own = typed && !matches.some((item) => item.tag.toLowerCase() === typed.toLowerCase()) && !taken.has(typed.toLowerCase());
  const add = (tag, topicCategory = '') => {
    const next = addTopic(caption, tag);
    if (next.length > maxLength) return;
    onCaption(next);
    if (topicCategory && onCategory && CATEGORIES.some((item) => item.id === topicCategory)) onCategory(topicCategory);
    setText('');
  };
  return (
    <div className="min-w-0" data-topic-picker="">
      <label className={ui.label}>Topics
        <input
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, 48))}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (typed) add(typed, findTopics(typed, 1).find((item) => item.tag.toLowerCase() === typed.toLowerCase())?.category); } }}
          placeholder="Search topics or type your own"
          aria-label="Search or add a topic"
          className="cp-input cp-search mt-1 h-11 w-full rounded-full px-4 text-[14px]"
        />
      </label>
      {chosen.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2" data-topic-chosen="">
          {chosen.map((tag) => (
            <button key={tag} type="button" onClick={() => onCaption(removeTopic(caption, tag))} aria-label={`Remove topic ${tag}`} className={`${chip} bg-[#2563EB] text-white`}>
              <span className="truncate">#{tag}</span><X size={13} aria-hidden />
            </button>
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2" data-topic-suggestions="">
        {own && <button type="button" onClick={() => add(typed)} data-topic-own="" className={`${chip} border border-[#2563EB] text-cp-link`}><Plus size={13} aria-hidden /><span className="truncate">#{typed}</span></button>}
        {matches.map((item) => (
          <button key={item.tag} type="button" onClick={() => add(item.tag, item.category)} className={`${chip} bg-white/[0.06] text-cp-ink`}>#{item.tag}</button>
        ))}
      </div>
      {onCategory && (
        <label className="mt-3 flex items-center justify-between gap-3 text-[12.5px] text-cp-sub">
          Feed category
          <select value={category} onChange={(event) => onCategory(event.target.value)} aria-label="Feed category" className="cp-input h-9 rounded-full px-3 text-[13px]">
            {categoryChoices(keep).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}
