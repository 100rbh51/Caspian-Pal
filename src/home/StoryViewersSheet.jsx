import React, { useEffect, useState } from 'react';
import { Heart, Trash2 } from 'lucide-react';
import { Sheet } from '../travelUi';
import { ui } from '../travelTheme';
import { useBackLayer } from '../backStack';
import { userError } from '../userMessages';
import { Avatar } from '../reels/ReelTiles';
import { timeAgo } from '../reels/reelsApi';

const STORY_LIKE_EMOJI = '\u2764\uFE0F';

/**
 * Who viewed your story, newest first: photo, name, @username and when, with a red heart on the
 * photo of everyone who liked it, and Delete. Only you can read these lists, and never rows from
 * people you are blocked with (20261231140000).
 */
export default function StoryViewersSheet({ supabase, story, onOpenProfile, onDelete, onClose, isActive = true }) {
  const [state, setState] = useState({ status: 'loading', viewers: [], likes: 0, error: '' });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useBackLayer(isActive, () => {
    if (busy) return;
    if (confirm) setConfirm(false);
    else onClose();
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [views, reactions] = await Promise.all([
        supabase.from('story_views').select('user_id, viewed_at').eq('story_id', story.storyId).order('viewed_at', { ascending: false }).limit(500),
        supabase.from('story_reactions').select('user_id').eq('story_id', story.storyId).eq('emoji', STORY_LIKE_EMOJI).limit(500)
      ]);
      if (cancelled) return;
      if (views.error) {
        setState({ status: 'error', viewers: [], likes: 0, error: userError('Viewers could not be loaded.', views.error) });
        return;
      }
      const liked = new Set((reactions.data || []).map((row) => row.user_id));
      const rows = (views.data || []).filter((row) => row.user_id !== story.user_id);
      const ids = [...new Set([...rows.map((row) => row.user_id), ...liked])];
      const profiles = ids.length ? await supabase.from('profiles').select('id, username, full_name, avatar_url').in('id', ids) : { data: [] };
      if (cancelled) return;
      const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
      const seen = new Set(rows.map((row) => row.user_id));
      // Someone who liked without a view row (an older app) still shows.
      const extra = [...liked].filter((id) => !seen.has(id) && id !== story.user_id).map((id) => ({ user_id: id, viewed_at: null }));
      const viewers = [...rows, ...extra]
        .map((row) => ({ ...row, profile: byId.get(row.user_id), liked: liked.has(row.user_id) }))
        .filter((row) => row.profile?.username);
      setState({ status: 'ready', viewers, likes: liked.size, error: '' });
    })();
    return () => { cancelled = true; };
  }, [story.storyId, story.user_id, supabase]);

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const failed = await onDelete(story);
    setBusy(false);
    if (failed) setConfirm(false);
  };

  const count = state.viewers.length;
  return (
    <Sheet
      title={confirm ? 'Delete this story?' : state.status === 'ready' ? `${count} ${count === 1 ? 'viewer' : 'viewers'}` : 'Viewers'}
      onClose={onClose}
      busy={busy}
      footer={confirm ? (
        <div className="mb-1 flex gap-2">
          <button type="button" disabled={busy} onClick={() => setConfirm(false)} className={`${ui.secondary} h-11 flex-1 text-sm`}>Cancel</button>
          <button type="button" disabled={busy} onClick={() => void remove()} className={`${ui.danger} h-11 flex-1 text-sm`}>{busy ? 'Deleting…' : 'Delete'}</button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className={`${ui.danger} mb-1 h-11 w-full text-sm`}><Trash2 size={16} aria-hidden />Delete story</button>
      )}
    >
      {confirm ? (
        <p className="m-0 py-2 text-sm text-cp-sub">It will be removed for everyone. This can't be undone.</p>
      ) : (
        <>
          {state.status === 'loading' && (
            <div role="status" aria-label="Loading viewers" className="space-y-3 py-2">
              {[0, 1, 2].map((item) => <div key={item} className="h-11 animate-pulse rounded-xl bg-white/[0.04]" />)}
            </div>
          )}
          {state.status === 'error' && <p role="alert" className="py-6 text-center text-sm text-rose-300">{state.error}</p>}
          {state.status === 'ready' && count === 0 && <p className="m-0 py-8 text-center text-sm text-cp-sub">No one has viewed this story yet.</p>}
          {state.status === 'ready' && state.likes > 0 && (
            <p className="m-0 mb-2 flex items-center gap-1.5 text-xs text-cp-sub"><Heart size={13} aria-hidden className="fill-rose-500 text-rose-500" />{state.likes} {state.likes === 1 ? 'like' : 'likes'}</p>
          )}
          <ul className="m-0 list-none space-y-1 p-0">
            {state.viewers.map((row) => (
              <li key={row.user_id}>
                <button type="button" onClick={() => onOpenProfile(row.user_id)} className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left active:bg-white/[0.06]">
                  <span className="relative shrink-0">
                    <Avatar person={row.profile} className="h-11 w-11 text-sm" />
                    {row.liked && (
                      <span data-viewer-liked="" role="img" aria-label="Liked" className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-cp-card bg-rose-500 text-white">
                        <Heart size={10} aria-hidden className="fill-current" />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-cp-ink">{row.profile.full_name?.trim() || `@${row.profile.username}`}</span>
                    <span className="block truncate text-xs text-cp-sub">@{row.profile.username}{row.viewed_at ? ` · ${timeAgo(row.viewed_at)}` : ''}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
