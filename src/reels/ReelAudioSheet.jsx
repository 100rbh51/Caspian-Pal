import React, { useEffect, useState } from 'react';
import { Music2 } from 'lucide-react';
import ReelsIcon from '../ReelsIcon';
import { Sheet, Skeleton, SkeletonGroup } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import { compactCount, fetchReelsByAudio, isOriginalAudio } from './reelsApi';
import { ReelTile } from './ReelTiles';

const PAGE = 24;

/**
 * A sound's page: how many public Reels use it, those Reels, and "Use this audio", which starts
 * a new Reel with this track named on it. A Reel's original audio is its own, so it has no page.
 * onOpenReel gets the Reel tapped and the Reels listed, so a player can go through all of them.
 */
export default function ReelAudioSheet({ reel, onOpenReel, onUseAudio, onClose }) {
  const original = isOriginalAudio(reel);
  const name = original ? 'Original audio' : reel.audio_name.trim();
  const artist = original ? reel.username || '' : String(reel.audio_artist || '').trim();
  const [state, setState] = useState({ status: original ? 'ready' : 'loading', total: 0, reels: [], error: '', more: false });

  useEffect(() => {
    if (original) return undefined;
    let cancelled = false;
    void fetchReelsByAudio({ name, artist: artist || null, limit: PAGE }).then(({ total, reels, error, missing }) => {
      if (cancelled) return;
      if (error) {
        setState({ status: 'error', total: 0, reels: [], more: false, error: missing ? 'Audio pages are being set up. Check back in a few minutes.' : userError('Reels with this audio could not load.', error) });
        return;
      }
      setState({ status: 'ready', total, reels, error: '', more: false });
    });
    return () => { cancelled = true; };
  }, [original, name, artist]);

  const loadMore = async () => {
    setState((current) => ({ ...current, more: true }));
    const { reels, error } = await fetchReelsByAudio({ name, artist: artist || null, limit: PAGE, offset: state.reels.length });
    setState((current) => {
      const known = new Set(current.reels.map((item) => item.id));
      return { ...current, more: false, error: error ? userError('More Reels could not load.', error) : '', reels: [...current.reels, ...reels.filter((item) => !known.has(item.id))] };
    });
  };

  return (
    <Sheet title="Audio" onClose={onClose}>
      <div className="flex items-center gap-4 pb-4">
        <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-[#2563EB]/15 text-cp-link">
          <Music2 size={32} aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="m-0 line-clamp-2 break-words text-lg font-bold leading-snug text-cp-ink">{name}</p>
          {artist && <p className="m-0 mt-0.5 truncate text-sm text-cp-sub">{original ? `by ${artist}` : artist}</p>}
          {!original && state.status === 'ready' && (
            <p className="m-0 mt-1 text-xs font-semibold text-cp-faint">{compactCount(state.total)} {state.total === 1 ? 'Reel' : 'Reels'}</p>
          )}
        </div>
      </div>

      {original ? (
        <p className="m-0 rounded-xl bg-white/[0.04] p-3 text-sm leading-relaxed text-cp-sub">
          This sound was recorded with the Reel, so it isn't a shared track. When a Reel names its song, you can open that song here and use it in your own Reel.
        </p>
      ) : (
        <>
          <button type="button" onClick={() => onUseAudio({ name, artist })} className={`${ui.primary} h-11 w-full text-sm`}>
            <ReelsIcon size={17} aria-hidden /> Use this audio
          </button>
          <p className="m-0 mt-1.5 text-center text-[11px] text-cp-faint">Starts a new Reel with this track named on it.</p>
        </>
      )}

      {state.status === 'loading' && (
        <SkeletonGroup label="Loading Reels with this audio" className="mt-4 grid grid-cols-3 gap-1.5">
          {[0, 1, 2, 3, 4, 5].map((item) => <Skeleton key={item} className="aspect-[9/16] rounded-xl" />)}
        </SkeletonGroup>
      )}
      {state.error && <p role="alert" className="m-0 mt-4 text-center text-sm text-rose-300">{state.error}</p>}
      {!original && state.status === 'ready' && state.reels.length === 0 && !state.error && (
        <p className="m-0 py-8 text-center text-sm text-cp-sub">No public Reels use this audio yet. Yours could be the first.</p>
      )}
      {state.reels.length > 0 && (
        <ul className="m-0 mt-4 grid list-none grid-cols-3 gap-1.5 p-0" aria-label="Reels with this audio">
          {state.reels.map((item) => <li key={item.id}><ReelTile reel={item} onOpen={(picked) => onOpenReel(picked, state.reels)} /></li>)}
        </ul>
      )}
      {state.reels.length > 0 && state.reels.length < state.total && (
        <button type="button" disabled={state.more} onClick={() => void loadMore()} className={`${ui.secondary} mt-3 h-10 w-full text-sm`}>
          {state.more ? <span role="status" aria-label="Loading more" className="cp-skeleton inline-block h-3 w-16 rounded-full align-middle" /> : 'Show more'}
        </button>
      )}
      <div className="h-2" />
    </Sheet>
  );
}
