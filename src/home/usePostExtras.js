// Hooks for posts with a poll or a quote, and for counting a view of a post without photos.
import { useCallback, useEffect, useRef, useState } from 'react';
import { dbReason, fetchPostPolls, fetchQuotedItems, pollWithVote, votePostPoll } from './socialApi';
import { userError } from '../userMessages';

// ---------------------------------------------------------------------------
// One post's poll and quote, for the post viewer
// ---------------------------------------------------------------------------

export function usePostExtras(post) {
  const postId = post?.id || '';
  const hasPoll = Boolean(post?.has_poll);
  const quoteKind = post?.quote_kind || '';
  const quotedId = quoteKind === 'trip' ? post?.quoted_trip_id || '' : post?.quoted_post_id || '';
  const [poll, setPoll] = useState(undefined);
  const [original, setOriginal] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!postId || !hasPoll) return undefined;
    let cancelled = false;
    void fetchPostPolls([postId]).then(({ polls }) => {
      if (!cancelled) setPoll(polls.get(postId) || null);
    });
    return () => { cancelled = true; };
  }, [hasPoll, postId]);

  useEffect(() => {
    if (!quoteKind) return undefined;
    if (!quotedId) {
      // The original was deleted: the quote stays and says so.
      const timer = window.setTimeout(() => setOriginal(null), 0);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    void fetchQuotedItems(quoteKind === 'trip' ? { tripIds: [quotedId] } : { postIds: [quotedId] }).then((found) => {
      if (cancelled) return;
      setOriginal((quoteKind === 'trip' ? found.trips : found.posts).get(quotedId) || null);
    });
    return () => { cancelled = true; };
  }, [quoteKind, quotedId]);

  const vote = useCallback(async (optionId) => {
    if (!postId || busy) return;
    setBusy(true);
    setError('');
    const before = poll;
    setPoll((current) => pollWithVote(current, optionId));
    const result = await votePostPoll(postId, optionId);
    setBusy(false);
    if (result.error) {
      setPoll(before);
      setError(dbReason(result.error) || userError('Your vote could not be saved.', result.error));
      return;
    }
    setPoll(result.poll);
  }, [busy, poll, postId]);

  return { poll: hasPoll ? poll : null, original: quoteKind ? original : null, quoteKind, vote, busy, error };
}

// ---------------------------------------------------------------------------
// Seen on screen (for posts without photos, which have no media to watch)
// ---------------------------------------------------------------------------

export function useSeenOnce(ref, onSeen, { ms = 1500, threshold = 0.6, enabled = true } = {}) {
  const onSeenRef = useRef(onSeen);
  useEffect(() => { onSeenRef.current = onSeen; });
  useEffect(() => {
    const node = ref.current;
    if (!enabled || !node || typeof IntersectionObserver === 'undefined') return undefined;
    let timer = 0;
    let done = false;
    const observer = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer);
      if (done || !entry?.isIntersecting) return;
      timer = window.setTimeout(() => {
        done = true;
        observer.disconnect();
        onSeenRef.current?.();
      }, ms);
    }, { threshold });
    observer.observe(node);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [enabled, ms, ref, threshold]);
}
