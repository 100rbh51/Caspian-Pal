import React, { useEffect, useMemo, useRef, useState } from 'react';
import { EyeOff, Flag, Heart, MoreHorizontal, Send, Trash2, X } from 'lucide-react';
import { Sheet } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import {
  COMMENT_MAX, captionParts, compactCount, deleteReelComment, fetchReelComments, postReelComment,
  profileIdByUsername, setCommentHidden, setCommentLike, timeAgo
} from './reelsApi';
import { Avatar } from './ReelTiles';
import MentionInput from './MentionInput';
import { useHiddenAuthors } from '../hiddenAuthors';

// The calls the sheet makes for a Reel. A post passes its own (see home/homeApi.js).
const REEL_COMMENT_API = Object.freeze({
  fetch: fetchReelComments,
  post: ({ targetId, ...rest }) => postReelComment({ ...rest, reelId: targetId }),
  like: setCommentLike,
  hide: setCommentHidden,
  remove: deleteReelComment
});

// Comment text with tappable @mentions.
function CommentBody({ text, onMention }) {
  return (
    <p className="m-0 mt-0.5 whitespace-pre-line break-words text-sm text-cp-ink">
      {captionParts(text).map((part, index) => (part.mention
        ? <button key={index} type="button" data-mention="" onClick={() => onMention(part.mention)} className="font-semibold text-cp-link">{part.text}</button>
        : <React.Fragment key={index}>{part.text}</React.Fragment>))}
    </p>
  );
}

function CommentRow({ comment, reel, userId, liked, threaded, ownerBadge, canReport, reply = false, flash = '', onLike, onReply, onOptions, onProfile, onMention }) {
  const isCreator = comment.user_id === reel.user_id;
  const canManage = comment.user_id === userId || reel.user_id === userId || canReport;
  return (
    <div className={`-mx-1.5 flex gap-3 rounded-xl px-1.5 transition-colors duration-700 ${flash === comment.id ? 'bg-[#2563EB]/15' : ''}`} data-comment-id={comment.id}>
      <button type="button" onClick={() => onProfile(comment.user_id)} aria-label={`Open ${comment.username || 'member'}'s profile`} className={`cp-hit shrink-0 self-start ${comment.is_hidden ? 'opacity-60' : ''}`}>
        <Avatar person={comment} className={reply ? 'h-7 w-7 text-[11px]' : 'h-8 w-8 text-xs'} />
      </button>
      <div className="min-w-0 flex-1">
        <p className="m-0 flex flex-wrap items-center gap-x-1.5 text-xs text-cp-sub">
          <button type="button" onClick={() => onProfile(comment.user_id)} className="font-semibold text-cp-ink">{comment.username || 'Member'}</button>
          {isCreator && <span className="rounded bg-[#2563EB]/20 px-1.5 py-px text-[10px] font-bold text-cp-link">{ownerBadge}</span>}
          <span aria-hidden>·</span>
          <span>{timeAgo(comment.created_at)}</span>
        </p>
        {comment.is_hidden && (
          <p className="m-0 mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-amber-300"><EyeOff size={11} aria-hidden /> Hidden from others</p>
        )}
        <div className={comment.is_hidden ? 'opacity-60' : ''}><CommentBody text={comment.body} onMention={onMention} /></div>
        {threaded && (
          <div className="mt-1 flex items-center gap-4 text-xs font-semibold text-cp-sub">
            {!comment.is_hidden && <button type="button" onClick={() => onReply(comment)} className="py-1">Reply</button>}
            {canManage && (
              <button type="button" onClick={() => onOptions(comment)} aria-label="Comment options" className="flex h-6 w-6 items-center justify-center rounded-full text-cp-faint active:bg-white/[0.06] cp-hit">
                <MoreHorizontal size={15} />
              </button>
            )}
          </div>
        )}
        {!threaded && comment.user_id === userId && (
          <button type="button" onClick={() => onOptions(comment)} className="mt-1 py-1 text-xs font-semibold text-cp-sub">Delete</button>
        )}
      </div>
      {threaded && (
        <button
          type="button"
          disabled={comment.is_hidden}
          onClick={() => onLike(comment)}
          aria-pressed={liked}
          aria-label={liked ? 'Unlike comment' : 'Like comment'}
          className="cp-hit flex w-8 shrink-0 flex-col items-center self-start pt-1 text-cp-faint disabled:opacity-40"
        >
          <Heart size={15} className={liked ? 'fill-rose-500 text-rose-500' : ''} aria-hidden />
          {comment.likes_count > 0 && <span className="mt-0.5 text-[10px] tabular-nums">{compactCount(comment.likes_count)}</span>}
        </button>
      )}
    </div>
  );
}

/**
 * Comments on a reel: oldest first, with one level of replies, likes, tappable @mentions and
 * profiles. The creator can hide or delete any comment on their own reel. With focusCommentId (from a
 * notification) the sheet opens on that comment, with its thread open. Posts use the same sheet
 * with their own api, noun and badge, and onReport adds "Report comment" for other people's comments.
 */
export default function ReelCommentsSheet({
  reel, userId, fallbackUsername = '', focusCommentId = '', onCountChange, onOpenProfile, onClose,
  api = REEL_COMMENT_API, noun = 'Reel', ownerBadge = 'Creator', onReport = null
}) {
  const [state, setState] = useState({ status: 'loading', comments: [], error: '' });
  const [threaded, setThreaded] = useState(true);
  const [liked, setLiked] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set());
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [options, setOptions] = useState(null);
  const [endToken, setEndToken] = useState(0);
  const [flash, setFlash] = useState('');
  const listEnd = useRef(null);
  const input = useRef(null);
  const isOwner = reel.user_id === userId;

  useEffect(() => {
    let cancelled = false;
    void api.fetch(reel.id, userId).then((result) => {
      if (cancelled) return;
      if (result.error) {
        setState({ status: 'error', comments: [], error: userError('Comments could not be loaded.', result.error) });
        return;
      }
      setThreaded(result.threaded);
      setLiked(result.liked);
      setState({ status: 'ready', comments: result.comments, error: '' });
      const target = focusCommentId ? result.comments.find((comment) => comment.id === focusCommentId) : null;
      if (target) {
        if (target.parent_id) setOpen(new Set([target.parent_id]));
        setFlash(target.id);
      } else {
        setEndToken((value) => value + 1);
      }
    });
    return () => { cancelled = true; };
  }, [api, reel.id, userId, focusCommentId]);

  useEffect(() => {
    if (endToken) listEnd.current?.scrollIntoView({ block: 'end' });
  }, [endToken]);

  // The comment a notification is about: scrolled into view and lit up for a moment.
  useEffect(() => {
    if (!flash) return undefined;
    const frame = window.requestAnimationFrame(() => {
      listEnd.current?.parentElement?.querySelector(`[data-comment-id="${flash}"]`)?.scrollIntoView({ block: 'center' });
    });
    const timer = window.setTimeout(() => setFlash(''), 2600);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [flash]);

  // Top-level comments, and the replies under each (a reply whose comment is gone is left out).
  // Someone you block leaves the thread at once, with their replies.
  const { blocked: blockedAuthors } = useHiddenAuthors();
  const { top, repliesOf } = useMemo(() => {
    const shown = state.comments.filter((comment) => !blockedAuthors.has(comment.user_id));
    const known = new Set(shown.map((comment) => comment.id));
    const byParent = new Map();
    const roots = [];
    for (const comment of shown) {
      if (!comment.parent_id) roots.push(comment);
      else if (known.has(comment.parent_id)) {
        if (!byParent.has(comment.parent_id)) byParent.set(comment.parent_id, []);
        byParent.get(comment.parent_id).push(comment);
      }
    }
    return { top: roots, repliesOf: byParent };
  }, [blockedAuthors, state.comments]);

  const patch = (id, change) => setState((current) => ({
    ...current,
    comments: current.comments.map((comment) => (comment.id === id ? { ...comment, ...(typeof change === 'function' ? change(comment) : change) } : comment))
  }));

  const openProfile = (id) => {
    if (id && onOpenProfile) onOpenProfile(id);
  };

  const openMention = async (username) => {
    setError('');
    const { id, error: lookupError } = await profileIdByUsername(username);
    if (lookupError) setError(userError('That profile could not be opened.', lookupError));
    else if (!id) setError(`No member is called ${username}.`);
    else openProfile(id);
  };

  const startReply = (comment) => {
    const root = comment.parent_id || comment.id;
    setReplyTo({ id: root, username: comment.username || 'member' });
    setOpen((current) => new Set(current).add(root));
    if (comment.username) {
      const mention = `@${comment.username} `;
      setDraft((current) => (current.startsWith(mention) ? current : `${mention}${current.replace(/^@\S+\s/, '')}`));
    }
    window.requestAnimationFrame(() => input.current?.focus());
  };

  const cancelReply = () => {
    setReplyTo(null);
    setDraft((current) => current.replace(/^@\S+\s/, ''));
  };

  const submit = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    try {
      const { comment, error: insertError } = await api.post({ userId, fallbackUsername, targetId: reel.id, body, parentId: replyTo?.id || null });
      if (insertError) throw insertError;
      setState((current) => ({
        ...current,
        comments: [
          ...current.comments.map((item) => (comment.parent_id && item.id === comment.parent_id ? { ...item, replies_count: item.replies_count + 1 } : item)),
          comment
        ]
      }));
      if (!comment.parent_id) setEndToken((value) => value + 1);
      setDraft('');
      setReplyTo(null);
      onCountChange(reel.id, 1);
    } catch (insertError) {
      setError(userError(replyTo ? 'Your reply could not be posted.' : 'Comment could not be posted.', insertError));
    } finally {
      setBusy(false);
    }
  };

  const toggleLike = async (comment) => {
    const next = !liked.has(comment.id);
    const apply = (on) => {
      setLiked((current) => {
        const copy = new Set(current);
        if (on) copy.add(comment.id);
        else copy.delete(comment.id);
        return copy;
      });
      patch(comment.id, (current) => ({ likes_count: Math.max(current.likes_count + (on ? 1 : -1), 0) }));
    };
    apply(next);
    const { error: likeError } = await api.like(userId, comment.id, next);
    if (likeError) {
      apply(!next);
      setError(userError(next ? 'Could not like this comment.' : 'Could not remove your like.', likeError));
    }
  };

  const remove = async (comment) => {
    setOptions((current) => ({ ...current, busy: true }));
    const { error: deleteError } = await api.remove(comment.id);
    if (deleteError) {
      setOptions(null);
      setError(userError('Comment could not be deleted.', deleteError));
      return;
    }
    const gone = new Set([comment.id, ...(repliesOf.get(comment.id) || []).map((item) => item.id)]);
    setState((current) => ({
      ...current,
      comments: current.comments
        .filter((item) => !gone.has(item.id))
        .map((item) => (item.id === comment.parent_id ? { ...item, replies_count: Math.max(item.replies_count - 1, 0) } : item))
    }));
    if (replyTo && gone.has(replyTo.id)) cancelReply();
    onCountChange(reel.id, -gone.size);
    setOptions(null);
  };

  const setHidden = async (comment, hidden) => {
    setOptions((current) => ({ ...current, busy: true }));
    const { error: hideError } = await api.hide(comment.id, hidden);
    setOptions(null);
    if (hideError) {
      setError(userError(hidden ? 'Comment could not be hidden.' : 'Comment could not be shown again.', hideError));
      return;
    }
    patch(comment.id, { is_hidden: hidden });
  };

  const toggleReplies = (id) => setOpen((current) => {
    const copy = new Set(current);
    if (copy.has(id)) copy.delete(id);
    else copy.add(id);
    return copy;
  });

  const rowProps = {
    reel,
    userId,
    threaded,
    ownerBadge,
    canReport: Boolean(onReport),
    flash,
    onLike: (comment) => void toggleLike(comment),
    onReply: startReply,
    onOptions: (comment) => setOptions({ comment, confirm: !threaded, busy: false }),
    onProfile: openProfile,
    onMention: (name) => void openMention(name)
  };
  const option = options?.comment;
  const canDelete = option && (option.user_id === userId || isOwner);

  return (
    <>
      <Sheet
        title="Comments"
        onClose={onClose}
        footer={(
          <div className="mb-1">
            {replyTo && (
              <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-white/[0.04] px-3 py-1.5 text-xs text-cp-sub">
                <span className="min-w-0 truncate">Replying to <span className="font-semibold text-cp-ink">{replyTo.username}</span></span>
                <button type="button" onClick={cancelReply} aria-label="Cancel reply" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full active:bg-white/[0.06] cp-hit">
                  <X size={14} />
                </button>
              </div>
            )}
            <form onSubmit={submit} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <MentionInput
                  inputRef={input}
                  userId={userId}
                  placement="above"
                  value={draft}
                  onChange={setDraft}
                  maxLength={COMMENT_MAX}
                  aria-label={replyTo ? `Reply to ${replyTo.username}` : 'Add a comment'}
                  placeholder={replyTo ? 'Add a reply' : 'Add a comment'}
                  className="cp-input h-11 w-full rounded-full px-4 text-sm"
                />
              </div>
              <button type="submit" disabled={busy || !draft.trim()} aria-label={replyTo ? 'Post reply' : 'Post comment'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white transition active:scale-95 disabled:opacity-40">
                <Send size={18} />
              </button>
            </form>
          </div>
        )}
      >
        {error && <p role="alert" className="m-0 mb-2 text-xs text-rose-300">{error}</p>}
        {state.status === 'loading' && (
          <div role="status" aria-label="Loading comments" className="space-y-3 py-2">
            {[0, 1, 2].map((item) => <div key={item} className="h-10 animate-pulse rounded-xl bg-white/[0.04]" />)}
          </div>
        )}
        {state.status === 'error' && <p role="alert" className="py-8 text-center text-sm text-rose-300">{state.error}</p>}
        {state.status === 'ready' && top.length === 0 && (
          <p className="py-10 text-center text-sm text-cp-sub">No comments yet. Start the conversation.</p>
        )}
        {top.length > 0 && (
          <ul className="m-0 list-none space-y-4 p-0 py-1">
            {top.map((comment) => {
              const replies = repliesOf.get(comment.id) || [];
              const expanded = open.has(comment.id);
              return (
                <li key={comment.id}>
                  <CommentRow comment={comment} liked={liked.has(comment.id)} {...rowProps} />
                  {replies.length > 0 && (
                    <div className="ml-11 mt-1.5">
                      <button type="button" aria-expanded={expanded} onClick={() => toggleReplies(comment.id)} className="flex items-center gap-2 py-1 text-xs font-semibold text-cp-sub">
                        <span aria-hidden className="h-px w-6 bg-white/20" />
                        {expanded ? 'Hide replies' : `View ${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}`}
                      </button>
                      {expanded && (
                        <ul className="m-0 mt-2 list-none space-y-3 p-0">
                          {replies.map((item) => (
                            <li key={item.id}><CommentRow comment={item} liked={liked.has(item.id)} reply {...rowProps} /></li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div ref={listEnd} />
      </Sheet>

      {option && (
        <Sheet title={options.confirm ? 'Delete this comment?' : 'Comment options'} onClose={() => setOptions(null)} busy={options.busy}>
          {options.confirm ? (
            <>
              <p className="m-0 text-sm text-cp-sub">
                {option.parent_id || !repliesOf.get(option.id)?.length ? 'It will be removed for everyone.' : 'It will be removed for everyone, with its replies.'} This can't be undone.
              </p>
              <div className="mt-5 flex gap-2 pb-2">
                <button type="button" disabled={options.busy} onClick={() => setOptions(null)} className={`${ui.secondary} h-11 flex-1 text-sm`}>Cancel</button>
                <button type="button" disabled={options.busy} onClick={() => void remove(option)} className={`${ui.danger} h-11 flex-1 text-sm`}>{options.busy ? 'Deleting…' : 'Delete'}</button>
              </div>
            </>
          ) : (
            <div className="pb-2">
              {isOwner && option.user_id !== userId && (
                <button type="button" disabled={options.busy} onClick={() => void setHidden(option, !option.is_hidden)} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left text-cp-ink active:bg-white/[0.06]">
                  <EyeOff size={20} className="text-cp-sub" aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{option.is_hidden ? 'Show comment' : 'Hide comment'}</span>
                    <span className="block text-xs text-cp-sub">{option.is_hidden ? `Everyone who can see this ${noun} will see it again` : 'Only you and the writer will see it'}</span>
                  </span>
                </button>
              )}
              {onReport && option.user_id !== userId && (
                <button type="button" disabled={options.busy} onClick={() => { setOptions(null); onReport(option); }} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left text-cp-ink active:bg-white/[0.06]">
                  <Flag size={20} className="text-cp-sub" aria-hidden />
                  <span className="text-[15px] font-semibold">Report comment</span>
                </button>
              )}
              {canDelete && (
                <button type="button" disabled={options.busy} onClick={() => setOptions((current) => ({ ...current, confirm: true }))} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left text-rose-300 active:bg-white/[0.06]">
                  <Trash2 size={20} aria-hidden />
                  <span className="text-[15px] font-semibold">Delete comment</span>
                </button>
              )}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
