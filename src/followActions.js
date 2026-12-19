import { useCallback, useState } from 'react';

/** 'following' | 'requested' | 'follow', from App's live follow lists. */
export const followStateFor = (id, followingUserIds = [], pendingFollowUserIds = []) => (
  followingUserIds.includes(id) ? 'following' : pendingFollowUserIds.includes(id) ? 'requested' : 'follow'
);

/** Wraps App's toggleFollow so each card shows its own busy state and can't double-submit. */
export function useFollowAction(onToggleFollow) {
  const [busyIds, setBusyIds] = useState(() => new Set());
  const toggle = useCallback(async (id) => {
    setBusyIds((previous) => new Set(previous).add(id));
    try {
      await onToggleFollow(id);
    } finally {
      setBusyIds((previous) => {
        const next = new Set(previous);
        next.delete(id);
        return next;
      });
    }
  }, [onToggleFollow]);
  return [busyIds, toggle];
}
