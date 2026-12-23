import React, { useEffect, useRef, useState } from 'react';
import { Send, Trash2 } from 'lucide-react';
import { supabase } from '../supabase';
import { Sheet } from '../travelUi';
import { userError } from '../userMessages';
import { reelAuthor } from './reelsApi';

const COLUMNS = 'id, reel_id, user_id, username, avatar_url, body, created_at';

const ago = (value) => {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (!Number.isFinite(seconds) || seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d`;
  return `${Math.floor(seconds / 604800)}w`;
};

/** Comments on a reel: newest last, with your own deletable. */
export default function ReelCommentsSheet({ reel, userId, fallbackUsername = '', onCountChange, onClose }) {
  const [state, setState] = useState({ status: 'loading', comments: [], error: '' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listEnd = useRef(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error: loadError } = await supabase.from('reel_comments').select(COLUMNS)
        .eq('reel_id', reel.id).order('created_at', { ascending: true }).limit(200);
      if (cancelled) return;
      if (loadError) {
        setState({ status: 'error', comments: [], error: userError('Comments could not be loaded.', loadError) });
        return;
      }
      const rows = data || [];
      const ids = [...new Set(rows.map((row) => row.user_id))];
      const profiles = ids.length ? await supabase.from('profiles').select('id,username,avatar_url').in('id', ids) : { data: [] };
      if (cancelled) return;
      const byId = new Map((profiles.data || []).map((row) => [row.id, row]));
      setState({
        status: 'ready',
        error: '',
        comments: rows.map((row) => ({ ...row, username: byId.get(row.user_id)?.username || row.username, avatar_url: byId.get(row.user_id)?.avatar_url || row.avatar_url }))
      });
    })();
    return () => { cancelled = true; };
  }, [reel.id]);

  useEffect(() => {
    if (state.status === 'ready') listEnd.current?.scrollIntoView({ block: 'end' });
  }, [state.status, state.comments.length]);

  const submit = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      const author = await reelAuthor(userId, fallbackUsername);
      const { data, error: insertError } = await supabase.from('reel_comments').insert({
        reel_id: reel.id, user_id: userId, username: author.username, avatar_url: author.avatarUrl, body: body.slice(0, 2000)
      }).select(COLUMNS).single();
      if (insertError) throw insertError;
      setState((current) => ({ ...current, comments: [...current.comments, data] }));
      setDraft('');
      onCountChange(reel.id, 1);
    } catch (insertError) {
      setError(userError('Comment could not be posted.', insertError));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (comment) => {
    const { error: deleteError } = await supabase.from('reel_comments').delete().eq('id', comment.id).eq('user_id', userId);
    if (deleteError) {
      setError(userError('Comment could not be deleted.', deleteError));
      return;
    }
    setState((current) => ({ ...current, comments: current.comments.filter((item) => item.id !== comment.id) }));
    onCountChange(reel.id, -1);
  };

  return (
    <Sheet
      title="Comments"
      onClose={onClose}
      footer={(
        <form onSubmit={submit} className="mb-1 flex items-center gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Add a comment</span>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={2000}
              placeholder="Add a comment"
              className="cp-input h-11 w-full rounded-full px-4 text-sm"
            />
          </label>
          <button type="submit" disabled={busy || !draft.trim()} aria-label="Post comment" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white transition active:scale-95 disabled:opacity-40">
            <Send size={18} />
          </button>
        </form>
      )}
    >
      {error && <p role="alert" className="m-0 mb-2 text-xs text-rose-300">{error}</p>}
      {state.status === 'loading' && (
        <div role="status" aria-label="Loading comments" className="space-y-3 py-2">
          {[0, 1, 2].map((item) => <div key={item} className="h-10 animate-pulse rounded-xl bg-white/[0.04]" />)}
        </div>
      )}
      {state.status === 'error' && <p role="alert" className="py-8 text-center text-sm text-rose-300">{state.error}</p>}
      {state.status === 'ready' && state.comments.length === 0 && (
        <p className="py-10 text-center text-sm text-cp-sub">No comments yet. Start the conversation.</p>
      )}
      {state.comments.length > 0 && (
        <ul className="m-0 list-none space-y-4 p-0 py-1">
          {state.comments.map((comment) => (
            <li key={comment.id} className="flex gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-xs font-bold text-white">
                {comment.avatar_url ? <img src={comment.avatar_url} alt="" className="h-full w-full object-cover" /> : (comment.username || 'M').slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-xs text-cp-sub"><span className="font-semibold text-cp-ink">{comment.username || 'Member'}</span> · {ago(comment.created_at)}</p>
                <p className="m-0 mt-0.5 whitespace-pre-line break-words text-sm text-cp-ink">{comment.body}</p>
              </div>
              {comment.user_id === userId && (
                <button type="button" onClick={() => void remove(comment)} aria-label="Delete comment" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-cp-faint hover:text-rose-300">
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div ref={listEnd} />
    </Sheet>
  );
}
