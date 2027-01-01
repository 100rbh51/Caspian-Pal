// Search's topic list: the feed categories, 100+ travel hashtags, or any tag you type.
import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { Sheet } from '../travelUi';
import { CategoryIcon } from '../reels/ReelCategoryPicker';
import { CATEGORIES, FOR_YOU_CHIP } from '../reels/reelCategories';
import { findTopics, toTag, TOPICS } from '../topics';

const chip = 'cp-hit inline-flex h-9 max-w-full items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold';
const heading = 'm-0 pb-2 pt-4 text-[13px] font-semibold text-cp-sub';

export default function TopicSheet({ chip: active, onPick, onTag, onClose }) {
  const [text, setText] = useState('');
  const typed = toTag(text);
  const categories = CATEGORIES.filter((item) => item.label.toLowerCase().includes(text.trim().toLowerCase()));
  const topics = findTopics(text, TOPICS.length);
  const exact = topics.some((item) => item.tag.toLowerCase() === typed.toLowerCase());
  return (
    <Sheet title="Choose a topic" onClose={onClose}>
      <form onSubmit={(event) => { event.preventDefault(); if (typed) onTag(typed); }}>
        <input value={text} onChange={(event) => setText(event.target.value.slice(0, 48))} placeholder="Search any topic" aria-label="Search any topic" className="cp-input cp-search h-11 w-full rounded-full px-4 text-[14px]" />
      </form>
      {typed && !exact && (
        <button type="button" onClick={() => onTag(typed)} data-topic-own="" className={`${chip} mt-3 bg-[#2563EB] text-white`}><Search size={14} aria-hidden /><span className="truncate">Search #{typed}</span></button>
      )}
      {(!typed || categories.length > 0) && <h3 className={heading}>Feed</h3>}
      <div className="flex flex-wrap gap-2">
        {!typed && <button type="button" aria-pressed={active === FOR_YOU_CHIP} onClick={() => onPick(FOR_YOU_CHIP)} className={`${chip} ${active === FOR_YOU_CHIP ? 'bg-[#2563EB] text-white' : 'bg-white/[0.06] text-cp-ink'}`}>All</button>}
        {categories.map((item) => (
          <button key={item.id} type="button" aria-pressed={active === item.label} onClick={() => onPick(item.label)} className={`${chip} ${active === item.label ? 'bg-[#2563EB] text-white' : 'bg-white/[0.06] text-cp-ink'}`}>
            <CategoryIcon id={item.id} size={15} aria-hidden />{item.label}
          </button>
        ))}
      </div>
      {topics.length > 0 && <h3 className={heading}>Topics</h3>}
      <div className="flex flex-wrap gap-2 pb-3" data-topic-list="">
        {topics.map((item) => <button key={item.tag} type="button" onClick={() => onTag(item.tag)} className={`${chip} bg-white/[0.06] text-cp-ink`}>#{item.tag}</button>)}
      </div>
    </Sheet>
  );
}
