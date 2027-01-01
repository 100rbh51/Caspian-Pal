// Reels you are tagged in, on your Tagged tab. A waiting tag can be approved or removed.
import React, { useEffect, useState } from 'react';
import { Play, X } from 'lucide-react';
import { reelExtrasSupported } from '../reels/reelTags';

export default function TaggedReels({ supabase, userId, onOpenReel, refreshToken }) {
  const [rows, setRows] = useState([]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      if (!(await reelExtrasSupported())) return;
      const { data: tags } = await supabase.from('reel_tags').select('reel_id,status').eq('tagged_user_id', userId).order('created_at', { ascending: false }).limit(60);
      if (!tags?.length) { if (live) setRows([]); return; }
      const { data: reels } = await supabase.from('reels').select('id,username,thumbnail_url').in('id', tags.map((tag) => tag.reel_id));
      const byId = new Map((reels || []).map((reel) => [reel.id, reel]));
      if (live) setRows(tags.flatMap((tag) => (byId.has(tag.reel_id) ? [{ ...byId.get(tag.reel_id), status: tag.status }] : [])));
    };
    void load();
    return () => { live = false; };
  }, [refreshToken, supabase, userId]);

  const answer = async (reel, approve) => {
    const table = supabase.from('reel_tags');
    const { error } = await (approve ? table.update({ status: 'accepted' }) : table.delete()).eq('reel_id', reel.id).eq('tagged_user_id', userId);
    if (!error) setRows((now) => (approve ? now.map((item) => (item.id === reel.id ? { ...item, status: 'accepted' } : item)) : now.filter((item) => item.id !== reel.id)));
  };

  if (!rows.length) return null;
  return (
    <section aria-label="Reels you are tagged in" data-tagged-reels="" className="px-4 pb-3 pt-2">
      <h2 className="m-0 mb-2 text-sm font-bold">Reels</h2>
      <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0">
        {rows.map((reel) => (
          <li key={reel.id} className="min-w-0">
            <div className="relative">
              <button type="button" onClick={() => onOpenReel?.(reel.id)} aria-label={`Open the Reel by ${reel.username || 'member'}`} className="relative block aspect-[9/16] w-full overflow-hidden rounded-lg bg-zinc-900">
                {reel.thumbnail_url && <img src={reel.thumbnail_url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                <Play size={14} aria-hidden fill="currentColor" className="absolute bottom-1.5 left-1.5 text-white drop-shadow" />
              </button>
              <button type="button" onClick={() => void answer(reel, false)} aria-label="Remove my tag" className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white cp-hit"><X size={14} /></button>
            </div>
            {reel.status === 'pending' && <button type="button" onClick={() => void answer(reel, true)} className="mt-1 h-8 w-full rounded-full bg-[#2563EB] text-xs font-bold text-white">Approve tag</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
