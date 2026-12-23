import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Heart, MapPin, MessageCircle, Send, Share2 } from 'lucide-react';
import { FeedMedia } from './FeedMedia';
import { EmptyState, ListRowSkeleton, Sheet, SkeletonGroup, TravellerAvatar, VerifiedBadge } from './travelUi';
import { useBackLayer } from './backStack';
import { shareWithDevice } from './deviceShare';
import { SITE_URL, agoLabel, captionParts, profileIdByUsername } from './reels/reelsApi';
import { userError } from './userMessages';

const COMMENT_COLUMNS = 'id, post_id, user_id, username, avatar_url, body, created_at';
const COMMENT_MAX = 2000;

// Caption or comment text with tappable @mentions and #tags.
function LinkedText({ text, onTag, onMention }) {
  return captionParts(text).map((part, index) => {
    if (part.tag) {
      return <button key={index} type="button" onClick={() => onTag(part.tag)} className="font-semibold text-cp-link">{part.text}</button>;
    }
    if (part.mention) {
      return <button key={index} type="button" onClick={() => onMention(part.mention)} className="font-semibold text-cp-link">{part.text}</button>;
    }
    return <React.Fragment key={index}>{part.text}</React.Fragment>;
  });
}

/**
 * A post opened from Search: swipe through its photos, like (or double-tap), comment, share, save,
 * follow its author, and open the @mentions and #tags in its caption. Back, the Android back
 * button or Escape closes the comments first, then the post.
 */
export default function PostViewer({
  post, supabase, currentUser, isActive = true, followState = 'follow', followBusy = false,
  onToggleFollow, onOpenProfile, onOpenTag, onClose
}) {
  const userId = currentUser?.id || '';
  const isOwn = post.user_id === userId;
  const [state, setState] = useState({ status: 'loading', liked: false, saved: false, likes: post.likes_count, comments: post.comments_count });
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [thread, setThread] = useState({ status: 'idle', items: [], error: '' });
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  const [toast, setToast] = useState('');
  const pending = useRef({ like: false, save: false });
  const toastTimer = useRef(0);
  const ownProfile = useRef(null);

  const notify = useCallback((text) => {
    window.clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  // Your like and save, and the latest counts. A post that is gone (or now private) says so.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [fresh, like, save] = await Promise.all([
        supabase.from('posts').select('id, likes_count, comments_count').eq('id', post.id).maybeSingle(),
        supabase.from('post_likes').select('post_id').eq('post_id', post.id).eq('user_id', userId).maybeSingle(),
        supabase.from('post_saves').select('post_id').eq('post_id', post.id).eq('user_id', userId).maybeSingle()
      ]);
      if (cancelled) return;
      if (!fresh.error && !fresh.data) {
        setState((current) => ({ ...current, status: 'gone' }));
        return;
      }
      setState((current) => ({
        ...current,
        status: 'ready',
        liked: Boolean(like.data),
        saved: Boolean(save.data),
        likes: Number(fresh.data?.likes_count ?? current.likes) || 0,
        comments: Number(fresh.data?.comments_count ?? current.comments) || 0
      }));
    })();
    return () => { cancelled = true; };
  }, [post.id, supabase, userId]);

  useBackLayer(isActive, () => {
    if (commentsOpen) setCommentsOpen(false);
    else onClose();
  });

  const toggleLike = async (want = !state.liked) => {
    if (!userId || pending.current.like || want === state.liked) return;
    pending.current.like = true;
    setState((current) => ({ ...current, liked: want, likes: Math.max(0, current.likes + (want ? 1 : -1)) }));
    const { error } = want
      ? await supabase.from('post_likes').insert({ post_id: post.id, user_id: userId })
      : await supabase.from('post_likes').delete().eq('post_id', post.id).eq('user_id', userId);
    pending.current.like = false;
    if (error) {
      setState((current) => ({ ...current, liked: !want, likes: Math.max(0, current.likes + (want ? -1 : 1)) }));
      notify(userError(want ? 'Like could not be saved.' : 'Your like could not be removed.', error));
      return;
    }
    const { data } = await supabase.from('posts').select('likes_count').eq('id', post.id).maybeSingle();
    if (data) setState((current) => ({ ...current, likes: Number(data.likes_count) || 0 }));
  };

  const toggleSave = async () => {
    if (!userId || pending.current.save) return;
    const want = !state.saved;
    pending.current.save = true;
    setState((current) => ({ ...current, saved: want }));
    const { error } = want
      ? await supabase.from('post_saves').insert({ post_id: post.id, user_id: userId })
      : await supabase.from('post_saves').delete().eq('post_id', post.id).eq('user_id', userId);
    pending.current.save = false;
    if (error) {
      setState((current) => ({ ...current, saved: !want }));
      notify(userError('Save could not be updated.', error));
      return;
    }
    notify(want ? 'Saved. Find it in your profile under Saved.' : 'Removed from Saved.');
  };

  const share = async () => {
    const url = `${SITE_URL}/@${encodeURIComponent(post.username || '')}`;
    const text = post.caption ? post.caption.slice(0, 140) : `A post by @${post.username} on Caspian`;
    try {
      const result = await shareWithDevice({ title: `@${post.username} on Caspian`, text, url, dialogTitle: 'Share post' });
      if (result !== 'unavailable') return;
      await navigator.clipboard.writeText(url);
      notify('Link copied.');
    } catch {
      notify('Could not share right now. Try again in a moment.');
    }
  };

  const openMention = async (username) => {
    const { id, error } = await profileIdByUsername(username);
    if (error) notify(userError('That profile could not be opened.', error));
    else if (!id) notify(`No member is called @${username}.`);
    else onOpenProfile(id);
  };

  const loadComments = async () => {
    setThread({ status: 'loading', items: [], error: '' });
    const { data, error } = await supabase.from('post_comments').select(COMMENT_COLUMNS)
      .eq('post_id', post.id).order('created_at', { ascending: true }).limit(300);
    if (error) {
      setThread({ status: 'error', items: [], error: userError('Comments could not be loaded.', error) });
      return;
    }
    setThread({ status: 'ready', items: data || [], error: '' });
  };

  const openComments = () => {
    setCommentsOpen(true);
    void loadComments();
  };

  const postComment = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || body.length > COMMENT_MAX || posting || !userId) return;
    setPosting(true);
    if (!ownProfile.current) {
      const { data, error } = await supabase.from('profiles').select('username, avatar_url').eq('id', userId).single();
      if (error) {
        setPosting(false);
        notify(userError('Comment could not be posted.', error));
        return;
      }
      ownProfile.current = data;
    }
    const { data, error } = await supabase.from('post_comments').insert({
      post_id: post.id, user_id: userId, username: ownProfile.current.username, avatar_url: ownProfile.current.avatar_url, body
    }).select(COMMENT_COLUMNS).single();
    setPosting(false);
    if (error) {
      notify(userError('Comment could not be posted.', error));
      return;
    }
    setThread((current) => ({ ...current, status: 'ready', items: [...current.items, data] }));
    setState((current) => ({ ...current, comments: current.comments + 1 }));
    setDraft('');
  };

  const followLabel = followState === 'following' ? 'Following' : followState === 'requested' ? 'Requested' : 'Follow';

  return (
    <div className="cp-keep-dark fixed inset-0 z-[85] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={`Post by @${post.username || 'member'}`}>
      <header className="safe-top-header flex shrink-0 items-center gap-2.5 border-b border-white/[0.06] bg-black px-3 pb-2.5">
        <button type="button" aria-label="Back" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition active:scale-95 active:bg-white/10">
          <ArrowLeft size={21} aria-hidden />
        </button>
        <button type="button" onClick={() => onOpenProfile(post.user_id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
          <TravellerAvatar profile={post} size="h-9 w-9" className="ring-1 ring-white/10" />
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-1 text-[13px] font-bold"><span className="truncate">@{post.username || 'member'}</span><VerifiedBadge verified={post.is_verified} size={13} /></span>
            {post.location && <span className="flex min-w-0 items-center gap-1 text-[11px] text-zinc-400"><MapPin size={11} aria-hidden className="shrink-0" /><span className="truncate">{post.location}</span></span>}
          </span>
        </button>
        {!isOwn && userId && (
          <button
            type="button"
            disabled={followBusy}
            aria-label={followState === 'following' ? `Unfollow @${post.username}` : followState === 'requested' ? `Cancel follow request to @${post.username}` : `Follow @${post.username}`}
            onClick={() => void onToggleFollow(post.user_id)}
            className={`flex h-8 shrink-0 items-center rounded-full px-3.5 text-xs font-bold transition active:scale-95 disabled:opacity-60 ${followState === 'follow' ? 'bg-[#2563EB] text-white' : 'border border-white/[0.14] text-cp-ink-3'}`}
          >
            {followBusy ? '…' : followLabel}
          </button>
        )}
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-[max(1rem,var(--cp-safe-bottom))]">
        {state.status === 'gone' ? (
          <EmptyState icon={MapPin} title="This post is not available" description="It may have been deleted, or its account is private now." actionLabel="Back" onAction={onClose} className="py-20" />
        ) : (
          <>
            <div className="pt-2">
              <FeedMedia kind="post" urls={post.media_urls} label={`Post by @${post.username}`} onDoubleTap={() => void toggleLike(true)} />
            </div>
            <div className="flex items-center gap-4 px-3 pt-2.5">
              <button type="button" aria-label={state.liked ? 'Unlike' : 'Like'} aria-pressed={state.liked} disabled={state.status !== 'ready'} onClick={() => void toggleLike()} className={`transition-transform active:scale-90 disabled:opacity-50 ${state.liked ? 'text-rose-500' : 'text-white'}`}>
                <Heart size={25} fill={state.liked ? 'currentColor' : 'none'} />
              </button>
              <button type="button" aria-label="Comments" onClick={openComments} className="text-white"><MessageCircle size={24} /></button>
              <button type="button" aria-label="Share post" onClick={() => void share()} className="text-white"><Share2 size={23} /></button>
              <button type="button" aria-label={state.saved ? 'Remove from Saved' : 'Save'} aria-pressed={state.saved} disabled={state.status !== 'ready'} onClick={() => void toggleSave()} className="ml-auto text-white disabled:opacity-50">
                <Bookmark size={24} fill={state.saved ? 'currentColor' : 'none'} />
              </button>
            </div>
            <div className="px-3 pt-2 [overflow-wrap:anywhere]">
              <p className="m-0 text-[13px] font-bold">{state.likes.toLocaleString()} {state.likes === 1 ? 'like' : 'likes'}</p>
              {post.caption && (
                <p className="m-0 mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-zinc-200">
                  <button type="button" onClick={() => onOpenProfile(post.user_id)} className="mr-1 font-bold text-white">@{post.username}</button>
                  <LinkedText text={post.caption} onTag={onOpenTag} onMention={(name) => void openMention(name)} />
                </p>
              )}
              <button type="button" onClick={openComments} className="mt-1.5 block text-left text-[13px] text-cp-faint">
                {state.comments === 0 ? 'Add a comment' : state.comments === 1 ? 'View 1 comment' : `View all ${state.comments.toLocaleString()} comments`}
              </button>
              <p className="m-0 mt-1.5 text-[10px] uppercase tracking-wide text-cp-faint">{agoLabel(post.created_at)}</p>
            </div>
          </>
        )}
      </div>

      {toast && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(1.5rem,var(--cp-safe-bottom))] z-10 flex justify-center px-4">
          <p role="status" className="cp-pop-in m-0 max-w-sm rounded-2xl bg-zinc-900/95 px-4 py-3 text-sm text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)]">{toast}</p>
        </div>
      )}

      {commentsOpen && (
        <Sheet
          title="Comments"
          onClose={() => setCommentsOpen(false)}
          footer={(
            <form onSubmit={(event) => void postComment(event)} className="flex items-center gap-2 pb-1">
              <input
                value={draft}
                maxLength={COMMENT_MAX}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={`Comment as @${currentUser?.username || 'you'}`}
                aria-label="Write a comment"
                className="cp-input h-10 min-w-0 flex-1 rounded-full px-4 text-sm"
              />
              <button type="submit" aria-label="Post comment" disabled={!draft.trim() || posting} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white transition active:scale-95 disabled:opacity-40">
                <Send size={17} aria-hidden />
              </button>
            </form>
          )}
        >
          {thread.status === 'loading' && <SkeletonGroup label="Loading comments"><ListRowSkeleton rows={3} /></SkeletonGroup>}
          {thread.error && (
            <div role="alert" className="py-6 text-center text-sm text-rose-300">
              {thread.error}
              <button type="button" onClick={() => void loadComments()} className="ml-2 font-semibold underline">Retry</button>
            </div>
          )}
          {thread.status === 'ready' && thread.items.length === 0 && (
            <p className="m-0 py-8 text-center text-sm text-cp-sub">No comments yet. Start the conversation.</p>
          )}
          {thread.items.length > 0 && (
            <ul className="m-0 list-none space-y-4 p-0 pb-2">
              {thread.items.map((comment) => (
                <li key={comment.id} className="flex min-w-0 gap-3">
                  <button type="button" aria-label={`Open @${comment.username}'s profile`} onClick={() => onOpenProfile(comment.user_id)} className="shrink-0">
                    <TravellerAvatar profile={comment} size="h-8 w-8" />
                  </button>
                  <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <p className="m-0 text-[13px] leading-relaxed text-cp-ink-2">
                      <button type="button" onClick={() => onOpenProfile(comment.user_id)} className="mr-1 font-bold text-cp-ink">@{comment.username}</button>
                      <LinkedText text={comment.body} onTag={(tag) => { setCommentsOpen(false); onOpenTag(tag); }} onMention={(name) => void openMention(name)} />
                    </p>
                    <p className="m-0 mt-0.5 text-[11px] text-cp-faint">{agoLabel(comment.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </div>
  );
}
