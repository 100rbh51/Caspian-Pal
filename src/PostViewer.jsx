import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Flag, Heart, Link2, MapPin, MessageCircle, MoreHorizontal, Pencil, Route, Share2 } from 'lucide-react';
import { FeedMedia } from './FeedMedia';
import { EmptyState, PostSkeleton, Sheet, SkeletonGroup, TravellerAvatar, VerifiedBadge } from './travelUi';
import { useBackLayer } from './backStack';
import { shareWithDevice } from './deviceShare';
import { agoLabel, captionParts, profileIdByUsername } from './reels/reelsApi';
import { fetchPostById, postLink } from './home/homeApi';
import { userError } from './userMessages';
import { useHiddenAuthors } from './hiddenAuthors';
import { PostPoll, QuoteEmbed } from './home/PostExtras';
import { usePostExtras } from './home/usePostExtras';
import { recordPostView } from './home/socialApi';
import { openLocationSheet } from './components/locationSheet';
import PostInsightsSheet from './home/PostInsightsSheet';

const PostCommentsSheet = lazy(() => import('./home/PostCommentsSheet'));
const ReportSheet = lazy(() => import('./ReportSheet'));
const EditPostSheet = lazy(() => import('./home/PostEditSheets').then((module) => ({ default: module.EditPostSheet })));

// Caption text with tappable @mentions and #tags.
export function LinkedText({ text, onTag, onMention }) {
  return captionParts(text).map((part, index) => {
    if (part.tag) {
      return <button key={index} type="button" onClick={() => onTag(part.tag)} className="font-semibold text-cp-link">{part.text}</button>;
    }
    if (part.mention) {
      return <button key={index} type="button" data-mention="" onClick={() => onMention(part.mention)} className="font-semibold text-cp-link">{part.text}</button>;
    }
    return <React.Fragment key={index}>{part.text}</React.Fragment>;
  });
}

/**
 * One post, full screen: swipe through its photos, like (or double-tap), comment with replies,
 * share, save, follow its author, and open the @mentions, #tags, tagged people and linked trip.
 * Opened from Search with the post, or from a notification or a link with just its id (it then
 * loads the post, and says so if it is gone or private). focusCommentId opens the comments on that
 * comment (openComments opens them without one). The ⋮ menu copies the link, shares, reports the post, or edits your own post.
 * Back, the Android back button or Escape closes what is on top first, then the post. layer: its
 * z-index class (App shows it above a profile, Search under its own screens).
 * A poll or a quote can come without photos: then the words lead. onOpenPost opens a quoted post.
 */
export default function PostViewer({
  post: givenPost = null, postId = '', focusCommentId = '', openComments = false, supabase, currentUser, isActive = true,
  followState = 'follow', followBusy = false, followStateFor = null, followBusyFor = null, onToggleFollow, onOpenProfile, onOpenTag, onOpenTrip = null,
  onPostChanged = null, onOpenPost = null, layer = 'z-[85]', onClose
}) {
  const id = givenPost?.id || postId;
  const userId = currentUser?.id || '';
  const [post, setPost] = useState(givenPost);
  const isOwn = Boolean(post) && post.user_id === userId;
  const { blocked: blockedAuthors } = useHiddenAuthors();
  const [state, setState] = useState({ status: 'loading', liked: false, saved: false, likes: Number(givenPost?.likes_count) || 0, comments: Number(givenPost?.comments_count) || 0 });
  const [commentsOpen, setCommentsOpen] = useState(Boolean(focusCommentId) || openComments);
  const [sheet, setSheet] = useState('');
  const [toast, setToast] = useState('');
  const pending = useRef({ like: false, save: false });
  const toastTimer = useRef(0);
  const givenPostRef = useRef(givenPost);

  const notify = useCallback((text) => {
    window.clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = window.setTimeout(() => setToast(''), 3200);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  // The post (fresh counts, tags, trip), your like and your save. A post that is gone (or now
  // private) says so; one given by Search stays on screen if the refresh fails.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [fresh, like, save] = await Promise.all([
        fetchPostById(id),
        supabase.from('post_likes').select('post_id').eq('post_id', id).eq('user_id', userId).maybeSingle(),
        supabase.from('post_saves').select('post_id').eq('post_id', id).eq('user_id', userId).maybeSingle()
      ]);
      if (cancelled) return;
      if (fresh.error && !givenPostRef.current) {
        setState((current) => ({ ...current, status: 'error' }));
        return;
      }
      if (!fresh.error && !fresh.post) {
        setState((current) => ({ ...current, status: 'gone' }));
        return;
      }
      if (fresh.post) setPost((current) => ({ ...(current || {}), ...fresh.post }));
      setState((current) => ({
        ...current,
        status: 'ready',
        liked: Boolean(like.data),
        saved: Boolean(save.data),
        likes: Number(fresh.post?.likes_count ?? current.likes) || 0,
        comments: Number(fresh.post?.comments_count ?? current.comments) || 0
      }));
    })();
    return () => { cancelled = true; };
  }, [id, supabase, userId]);

  // Opening a post counts one view (the database skips your own and repeats).
  const viewedRef = useRef('');
  useEffect(() => {
    if (state.status !== 'ready' || !userId || viewedRef.current === id) return;
    viewedRef.current = id;
    void recordPostView(id).then(({ error }) => {
      if (error) console.error('Post view count error:', error.message);
    });
  }, [id, state.status, userId]);

  // The comments, the menu and its sheets each take Back first; then Back closes the post.
  useBackLayer(isActive && !commentsOpen && !sheet, onClose);
  useBackLayer(isActive && (sheet === 'menu' || sheet === 'report'), () => setSheet(''));

  const toggleLike = async (want = !state.liked) => {
    if (!userId || pending.current.like || want === state.liked) return;
    pending.current.like = true;
    setState((current) => ({ ...current, liked: want, likes: Math.max(0, current.likes + (want ? 1 : -1)) }));
    const { error } = want
      ? await supabase.from('post_likes').insert({ post_id: id, user_id: userId })
      : await supabase.from('post_likes').delete().eq('post_id', id).eq('user_id', userId);
    pending.current.like = false;
    if (error) {
      setState((current) => ({ ...current, liked: !want, likes: Math.max(0, current.likes + (want ? -1 : 1)) }));
      notify(userError(want ? 'Like could not be saved.' : 'Your like could not be removed.', error));
      return;
    }
    const { data } = await supabase.from('posts').select('likes_count').eq('id', id).maybeSingle();
    const likes = Number(data?.likes_count) || 0;
    if (data) setState((current) => ({ ...current, likes }));
    onPostChanged?.(id, { liked: want, ...(data ? { likes_count: likes } : {}) });
  };

  const toggleSave = async () => {
    if (!userId || pending.current.save) return;
    const want = !state.saved;
    pending.current.save = true;
    setState((current) => ({ ...current, saved: want }));
    const { error } = want
      ? await supabase.from('post_saves').insert({ post_id: id, user_id: userId })
      : await supabase.from('post_saves').delete().eq('post_id', id).eq('user_id', userId);
    pending.current.save = false;
    if (error) {
      setState((current) => ({ ...current, saved: !want }));
      notify(userError('Save could not be updated.', error));
      return;
    }
    onPostChanged?.(id, { saved: want });
    notify(want ? 'Saved. Find it in your profile under Saved.' : 'Removed from Saved.');
  };

  const share = async () => {
    setSheet('');
    const url = postLink(id);
    const name = post?.username || 'member';
    const text = post?.caption ? post.caption.slice(0, 140) : `A post by ${name} on Caspian`;
    try {
      const result = await shareWithDevice({ title: `${name} on Caspian`, text, url, dialogTitle: 'Share post' });
      if (result !== 'unavailable') return;
      await navigator.clipboard.writeText(url);
      notify('Link copied.');
    } catch {
      notify('Could not share right now. Try again in a moment.');
    }
  };

  const copyLink = async () => {
    setSheet('');
    try {
      await navigator.clipboard.writeText(postLink(id));
      notify('Link copied.');
    } catch {
      notify('The link could not be copied.');
    }
  };

  const openMention = async (username) => {
    const { id: personId, error } = await profileIdByUsername(username);
    if (error) notify(userError('That profile could not be opened.', error));
    else if (!personId) notify(`No member is called ${username}.`);
    else onOpenProfile(personId);
  };

  const changeCount = (_, delta) => {
    const comments = Math.max(0, state.comments + delta);
    setState((current) => ({ ...current, comments: Math.max(0, current.comments + delta) }));
    onPostChanged?.(id, { comments_count: comments });
  };

  const saved = (fields, problem) => {
    setSheet('');
    setPost((current) => ({ ...current, ...fields }));
    onPostChanged?.(id, fields);
    notify(problem || 'Post updated.');
  };

  // followStateFor / followBusyFor answer for the loaded author (for a post opened by id).
  const follow = typeof followStateFor === 'function' ? followStateFor(post?.user_id || '') : followState;
  const followPending = typeof followBusyFor === 'function' ? followBusyFor(post?.user_id || '') : followBusy;
  const followLabel = follow === 'following' ? 'Following' : follow === 'requested' ? 'Requested' : 'Follow';
  const username = post?.username || 'member';
  const hideLikes = post?.hide_like_counts && !isOwn;
  // Blocking the author (here or anywhere else) closes the post off at once.
  const blockedAuthor = Boolean(post && !isOwn && blockedAuthors.has(post.user_id));
  const showPost = post && !blockedAuthor && state.status !== 'gone' && state.status !== 'error';
  const extras = usePostExtras(showPost ? post : null);
  const hasMedia = (post?.media_urls || post?.media || []).length > 0;
  const quotedOriginal = extras.original && blockedAuthors.has(extras.original.user_id) ? null : extras.original;
  const openQuoted = () => {
    if (!quotedOriginal?.id) return;
    if (extras.quoteKind === 'trip') onOpenTrip?.(quotedOriginal.id);
    else onOpenPost?.(quotedOriginal.id);
  };
  const canOpenQuoted = Boolean(quotedOriginal) && (extras.quoteKind === 'trip' ? Boolean(onOpenTrip) : Boolean(onOpenPost));

  return (
    <div className={`cp-keep-dark fixed inset-0 ${layer} flex flex-col bg-black text-white`} role="dialog" aria-modal="true" aria-label={post ? `Post by ${username}` : 'Post'}>
      <header className="safe-top-header flex shrink-0 items-center gap-2.5 border-b border-white/[0.06] bg-black px-3 pb-2.5">
        <button type="button" aria-label="Back" onClick={onClose} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition active:scale-95 active:bg-white/10 cp-hit">
          <ArrowLeft size={21} aria-hidden />
        </button>
        {showPost ? (
          // The author opens their profile; the place under the name opens the place sheet.
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button type="button" tabIndex={-1} aria-hidden onClick={() => onOpenProfile(post.user_id)} className="shrink-0 rounded-full">
              <TravellerAvatar profile={post} size="h-9 w-9" className="ring-1 ring-white/10" />
            </button>
            <span className="min-w-0">
              <button type="button" onClick={() => onOpenProfile(post.user_id)} className="flex min-w-0 max-w-full items-center gap-1 text-left text-[13px] font-bold"><span className="truncate">{username}</span><VerifiedBadge verified={post.is_verified} size={13} /></button>
              {post.location && (
                <button type="button" onClick={() => openLocationSheet(post.location)} aria-label={`Place: ${post.location}. Open the place`} data-viewer-place="" className="flex min-w-0 max-w-full items-center gap-1 py-0.5 text-left text-[11px] text-zinc-400">
                  <MapPin size={11} aria-hidden className="shrink-0" /><span className="truncate">{post.location}</span>
                </button>
              )}
            </span>
          </div>
        ) : <span className="min-w-0 flex-1 text-[15px] font-bold">Post</span>}
        {showPost && !isOwn && userId && (
          <button
            type="button"
            disabled={followPending}
            aria-label={follow === 'following' ? `Unfollow ${username}` : follow === 'requested' ? `Cancel follow request to ${username}` : `Follow ${username}`}
            onClick={() => void onToggleFollow(post.user_id)}
            className={`flex h-8 shrink-0 items-center rounded-full px-3.5 text-xs font-bold transition active:scale-95 disabled:opacity-60 ${follow === 'follow' ? 'bg-[#2563EB] text-white' : 'border border-white/[0.14] text-cp-ink-3'} cp-hit`}
          >
            {followPending ? '…' : followLabel}
          </button>
        )}
        {showPost && state.status === 'ready' && (
          <button type="button" aria-label="Post options" onClick={() => setSheet('menu')} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition active:scale-95 active:bg-white/10 cp-hit">
            <MoreHorizontal size={21} aria-hidden />
          </button>
        )}
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-[max(1rem,var(--cp-safe-bottom))]">
        {(state.status === 'gone' || blockedAuthor) && (
          <EmptyState icon={MapPin} title="This post is not available" description="It may have been deleted, or its account is private now." actionLabel="Back" onAction={onClose} className="py-20" />
        )}
        {state.status === 'error' && (
          <EmptyState icon={MapPin} title="This post could not be loaded" description="Check your connection and try again." actionLabel="Back" onAction={onClose} className="py-20" />
        )}
        {!post && state.status === 'loading' && <SkeletonGroup label="Loading post" className="pt-2"><PostSkeleton /></SkeletonGroup>}
        {showPost && (
          <>
            {hasMedia ? (
              <div>
                <FeedMedia kind="post" urls={post.media_urls || post.media || []} label={`Post by ${username}`} onDoubleTap={() => void toggleLike(true)} />
              </div>
            ) : (
              <div data-text-post className="px-3 pt-3 [overflow-wrap:anywhere]">
                {post.caption && (
                  <p className="m-0 whitespace-pre-wrap text-[16px] leading-relaxed text-white">
                    <LinkedText text={post.caption} onTag={onOpenTag} onMention={(name) => void openMention(name)} />
                  </p>
                )}
              </div>
            )}
            {(post.has_poll || extras.quoteKind) && (
              <div className="px-3">
                {post.has_poll && <PostPoll poll={extras.poll} busy={extras.busy} isOwn={isOwn} onVote={(optionId) => void extras.vote(optionId)} />}
                {extras.error && <p role="alert" className="m-0 mt-1.5 text-xs text-rose-300">{extras.error}</p>}
                {extras.quoteKind && <QuoteEmbed kind={extras.quoteKind} original={quotedOriginal} onOpen={canOpenQuoted ? openQuoted : null} />}
              </div>
            )}
            <div className="flex items-center gap-4 px-3 pt-2.5">
              <button type="button" aria-label={state.liked ? 'Unlike' : 'Like'} aria-pressed={state.liked} disabled={state.status !== 'ready'} onClick={() => void toggleLike()} className={`transition-transform active:scale-90 disabled:opacity-50 ${state.liked ? 'text-rose-500' : 'text-white'}`}>
                <Heart size={25} fill={state.liked ? 'currentColor' : 'none'} />
              </button>
              <button type="button" aria-label="Comments" onClick={() => setCommentsOpen(true)} className="text-white"><MessageCircle size={24} /></button>
              <button type="button" aria-label="Share post" onClick={() => void share()} className="text-white"><Share2 size={23} /></button>
              <button type="button" aria-label={state.saved ? 'Remove from Saved' : 'Save'} aria-pressed={state.saved} disabled={state.status !== 'ready'} onClick={() => void toggleSave()} className="ml-auto text-white disabled:opacity-50">
                <Bookmark size={24} fill={state.saved ? 'currentColor' : 'none'} />
              </button>
            </div>
            <div className="px-3 pt-2 [overflow-wrap:anywhere]">
              <p className="m-0 text-[13px] font-bold">
                {hideLikes ? 'Likes hidden' : `${state.likes.toLocaleString()} ${state.likes === 1 ? 'like' : 'likes'}`}
                {post.views_count != null && <span data-views className="font-normal text-zinc-400"> · {(Number(post.views_count) || 0).toLocaleString()} {Number(post.views_count) === 1 ? 'view' : 'views'}</span>}
                {isOwn && <button type="button" data-insights-link="" onClick={() => setSheet('insights')} className="ml-1.5 font-semibold text-cp-link cp-hit">Insights</button>}
              </p>
              {post.caption && hasMedia && (
                <p className="m-0 mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-zinc-200">
                  <button type="button" onClick={() => onOpenProfile(post.user_id)} className="mr-1 font-bold text-white">{username}</button>
                  <LinkedText text={post.caption} onTag={onOpenTag} onMention={(name) => void openMention(name)} />
                </p>
              )}
              {post.tagged?.length > 0 && (
                <p className="m-0 mt-1.5 text-[12px] text-zinc-400">
                  With{' '}
                  {post.tagged.map((person, index) => (
                    <React.Fragment key={person.id}>
                      {index > 0 && ', '}
                      <button type="button" onClick={() => onOpenProfile(person.id)} className="font-semibold text-cp-link">{person.username}</button>
                    </React.Fragment>
                  ))}
                </p>
              )}
              {post.trip && (
                <button type="button" disabled={!onOpenTrip} onClick={() => onOpenTrip?.(post.trip.id)} className="mt-2 flex max-w-full items-center gap-1.5 rounded-full border border-white/[0.12] px-3 py-1.5 text-[12px] font-semibold text-cp-link cp-hit">
                  <Route size={13} aria-hidden className="shrink-0" />
                  <span className="truncate">{[post.trip.title, post.trip.destination].filter(Boolean).join(' · ') || 'Trip'}</span>
                </button>
              )}
              <button type="button" onClick={() => setCommentsOpen(true)} className="mt-1.5 block text-left text-[13px] text-cp-faint">
                {state.comments === 0 ? 'Add a comment' : state.comments === 1 ? 'View 1 comment' : `View all ${state.comments.toLocaleString()} comments`}
              </button>
              <p className="m-0 mt-1.5 text-[10px] uppercase tracking-wide text-cp-faint">{agoLabel(post.created_at)}{post.edited_at ? ' · Edited' : ''}</p>
            </div>
          </>
        )}
      </div>

      {toast && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(1.5rem,var(--cp-safe-bottom))] z-10 flex justify-center px-4">
          <p role="status" className="cp-pop-in m-0 max-w-sm rounded-2xl bg-zinc-900/95 px-4 py-3 text-sm text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)]">{toast}</p>
        </div>
      )}

      {commentsOpen && showPost && (
        <Suspense fallback={null}>
          <PostCommentsSheet
            post={post}
            supabase={supabase}
            currentUser={currentUser}
            focusCommentId={focusCommentId}
            isActive={isActive}
            onCountChange={changeCount}
            onOpenProfile={(personId) => { setCommentsOpen(false); onOpenProfile(personId); }}
            onClose={() => setCommentsOpen(false)}
          />
        </Suspense>
      )}

      {sheet === 'menu' && (
        <Sheet title="Post options" onClose={() => setSheet('')}>
          <div className="pb-2">
            <button type="button" onClick={() => void copyLink()} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left text-cp-ink active:bg-white/[0.06]">
              <Link2 size={20} aria-hidden className="text-cp-sub" /><span className="text-[15px] font-semibold">Copy link</span>
            </button>
            <button type="button" onClick={() => void share()} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left text-cp-ink active:bg-white/[0.06]">
              <Share2 size={20} aria-hidden className="text-cp-sub" /><span className="text-[15px] font-semibold">Share</span>
            </button>
            {isOwn ? (
              <button type="button" onClick={() => setSheet('edit')} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left text-cp-ink active:bg-white/[0.06]">
                <Pencil size={20} aria-hidden className="text-cp-sub" /><span className="text-[15px] font-semibold">Edit post</span>
              </button>
            ) : (
              <button type="button" onClick={() => setSheet('report')} className="flex w-full items-center gap-3 rounded-xl px-2 py-3 text-left text-rose-300 active:bg-white/[0.06]">
                <Flag size={20} aria-hidden /><span className="text-[15px] font-semibold">Report post</span>
              </button>
            )}
          </div>
        </Sheet>
      )}
      {sheet === 'insights' && post && (
        <PostInsightsSheet supabase={supabase} postId={post.id} onOpenProfile={(personId) => { setSheet(''); onOpenProfile(personId); }} onClose={() => setSheet('')} />
      )}
      {sheet === 'report' && (
        <Suspense fallback={null}>
          <ReportSheet supabase={supabase} currentUser={currentUser} postId={id} subject="post" onClose={() => setSheet('')} />
        </Suspense>
      )}
      {sheet === 'edit' && post && (
        <Suspense fallback={null}>
          <EditPostSheet post={post} userId={userId} isActive={isActive} onSaved={saved} onClose={() => setSheet('')} />
        </Suspense>
      )}
    </div>
  );
}
