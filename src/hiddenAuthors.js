import { useSyncExternalStore } from 'react';

// The people the signed-in member blocked or muted, shared by every tab, so a block or mute
// takes effect at once in Home, Reels, Stories, comments and Search, without a reload.
//   setHiddenAuthors: the lists saved on the member's profile (App publishes them).
//   noteBlocked / noteMuted: a change made a moment ago, kept until the profile catches up.
// A block hides someone everywhere; a mute only from feeds, stories and Search results.

const EMPTY = Object.freeze({ blocked: new Set(), muted: new Set(), hidden: new Set() });
let base = { blocked: new Set(), muted: new Set() };
// id -> true (added) or false (removed), on top of the profile's lists.
const blockNotes = new Map();
const muteNotes = new Map();
let snapshot = EMPTY;
const listeners = new Set();

const apply = (set, notes) => {
  const next = new Set(set);
  notes.forEach((added, id) => {
    if (added) next.add(id);
    else next.delete(id);
  });
  return next;
};

const publish = () => {
  const blocked = apply(base.blocked, blockNotes);
  const muted = apply(base.muted, muteNotes);
  snapshot = Object.freeze({ blocked, muted, hidden: new Set([...blocked, ...muted]) });
  listeners.forEach((listener) => listener());
};

// A note is dropped once the profile's own list agrees with it.
const settle = (set, notes) => {
  notes.forEach((added, id) => {
    if (set.has(id) === added) notes.delete(id);
  });
};

export function setHiddenAuthors({ blocked = [], muted = [] } = {}) {
  const nextBlocked = new Set((blocked || []).filter(Boolean));
  const nextMuted = new Set((muted || []).filter(Boolean));
  const same = (a, b) => a.size === b.size && [...a].every((id) => b.has(id));
  if (same(nextBlocked, base.blocked) && same(nextMuted, base.muted) && snapshot !== EMPTY) return;
  base = { blocked: nextBlocked, muted: nextMuted };
  settle(base.blocked, blockNotes);
  settle(base.muted, muteNotes);
  publish();
}

export function noteBlocked(id, blocking) {
  if (!id) return;
  blockNotes.set(id, Boolean(blocking));
  publish();
}

export function noteMuted(id, muted) {
  if (!id) return;
  muteNotes.set(id, Boolean(muted));
  publish();
}

// On sign-out nobody is hidden any more.
export function resetHiddenAuthors() {
  base = { blocked: new Set(), muted: new Set() };
  blockNotes.clear();
  muteNotes.clear();
  snapshot = EMPTY;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getSnapshot = () => snapshot;

// { blocked, muted, hidden }: Sets of user ids. hidden is blocked plus muted.
export const useHiddenAuthors = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
export const hiddenAuthorsNow = () => snapshot;
