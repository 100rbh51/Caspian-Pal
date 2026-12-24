import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bookmark, Check, Folder, FolderInput, MoreHorizontal, Plus, Sparkles, Trash2 } from 'lucide-react';
import { EmptyState, Sheet, Skeleton, SkeletonGroup } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import {
  COLLECTION_LIMIT, COLLECTION_NAME_MAX, categoryLabel, createCollection, deleteCollection, fetchSaveState,
  fetchSavedReels, listCollections, reelMatches, renameCollection, saveReelTo, setReelSave
} from './reelsApi';
import { ReelPanel, ReelTile, SearchField } from './ReelTiles';

const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const MISSING = 'Collections are being set up. Check back in a few minutes.';

function OptionRow({ icon: Icon, label, note = '', selected = false, disabled = false, dashed = false, onClick }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors active:bg-white/[0.06] disabled:opacity-50 ${dashed ? 'border border-dashed border-white/[0.14]' : ''}`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${selected ? 'bg-[#2563EB] text-white' : 'bg-white/[0.06] text-cp-sub'}`}>
        <Icon size={18} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-cp-ink">{label}</span>
        {note && <span className="block truncate text-xs text-cp-sub">{note}</span>}
      </span>
      {selected && <Check size={18} className="shrink-0 text-cp-link" aria-hidden />}
    </button>
  );
}

function NewCollectionForm({ onCreate, onCancel, initial = '' }) {
  const [name, setName] = useState(initial);
  const [state, setState] = useState({ busy: false, error: '' });
  const submit = async (event) => {
    event.preventDefault();
    const clean = name.replace(/\s+/g, ' ').trim();
    if (!clean || state.busy) return;
    setState({ busy: true, error: '' });
    const error = await onCreate(clean);
    setState({ busy: false, error: error || '' });
  };
  return (
    <form onSubmit={submit} className="mt-2 rounded-xl border border-white/[0.08] p-3">
      <label className="block">
        <span className={ui.label}>Collection name</span>
        <input
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={COLLECTION_NAME_MAX}
          placeholder="Travel, Food spots, Learn"
          className={`${ui.input} mt-1.5`}
        />
      </label>
      {state.error && <p role="alert" className="m-0 mt-2 text-xs text-rose-300">{state.error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={state.busy} onClick={onCancel} className={`${ui.secondary} h-10 flex-1 text-sm`}>Cancel</button>
        <button type="submit" disabled={state.busy || !name.trim()} className={`${ui.primary} h-10 flex-1 text-sm`}>{state.busy ? 'Creating…' : 'Create'}</button>
      </div>
    </form>
  );
}

/**
 * Save to: keep a reel in All saved, or put it in one of your collections. Suggests a
 * collection named after the reel's category when you don't have one yet.
 */
export function ReelSaveSheet({ reel, userId, onSavedChange, onClose }) {
  const [state, setState] = useState({ status: 'loading', collections: [], saved: false, collectionId: null, error: '' });
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void Promise.all([listCollections(userId), fetchSaveState(userId, reel.id)]).then(([list, save]) => {
      if (cancelled) return;
      if (list.error || save.error) {
        setState((current) => ({ ...current, status: 'error', error: list.missing ? MISSING : userError('Your collections could not load.', list.error || save.error) }));
        return;
      }
      setState({ status: 'ready', collections: list.collections, saved: save.saved, collectionId: save.collectionId, error: '' });
    });
    return () => { cancelled = true; };
  }, [userId, reel.id]);

  const suggestion = categoryLabel(reel.category);
  const suggest = state.status === 'ready' && state.collections.length < COLLECTION_LIMIT
    && !state.collections.some((item) => sameName(item.name, suggestion));

  const choose = async (collectionId, list = state.collections) => {
    if (busy) return;
    const before = state;
    setBusy(true);
    setError('');
    setState((current) => ({ ...current, collections: list, saved: true, collectionId }));
    const { created, error: saveError } = await saveReelTo(userId, reel.id, collectionId);
    setBusy(false);
    if (saveError) {
      setState({ ...before, collections: list });
      setError(userError('This Reel could not be saved there.', saveError));
      return;
    }
    if (created) onSavedChange(reel.id, true);
  };

  const create = async (name) => {
    const { collection, error: createError } = await createCollection(name);
    if (createError) return userError('That collection could not be created.', createError);
    setCreating(false);
    await choose(collection.id, [...state.collections, collection]);
    return '';
  };

  const remove = async () => {
    setBusy(true);
    const { error: removeError } = await setReelSave(userId, reel.id, false);
    setBusy(false);
    if (removeError) {
      setError(userError('Could not remove it from saved.', removeError));
      return;
    }
    onSavedChange(reel.id, false);
    onClose();
  };

  return (
    <Sheet
      title="Save to"
      onClose={onClose}
      busy={busy}
      footer={(
        <div className="mb-1 flex gap-2">
          {state.saved && <button type="button" disabled={busy} onClick={() => void remove()} className={`${ui.danger} h-11 flex-1 text-sm`}>Remove from saved</button>}
          <button type="button" disabled={busy} onClick={onClose} className={`${ui.primary} h-11 flex-1 text-sm`}>Done</button>
        </div>
      )}
    >
      {error && <p role="alert" className="m-0 mb-2 text-xs text-rose-300">{error}</p>}
      {state.status === 'loading' && (
        <SkeletonGroup label="Loading collections" className="space-y-2 py-1">
          {[0, 1, 2].map((item) => <Skeleton key={item} className="h-12 rounded-xl" />)}
        </SkeletonGroup>
      )}
      {state.status === 'error' && <p role="alert" className="py-6 text-center text-sm text-rose-300">{state.error}</p>}
      {state.status === 'ready' && (
        <div role="radiogroup" aria-label="Save to" className="space-y-1 pb-2">
          <OptionRow icon={Bookmark} label="All saved" note="Every Reel you save" selected={state.saved && !state.collectionId} disabled={busy} onClick={() => void choose(null)} />
          {state.collections.map((item) => (
            <OptionRow key={item.id} icon={Folder} label={item.name} selected={state.saved && state.collectionId === item.id} disabled={busy} onClick={() => void choose(item.id)} />
          ))}
          {suggest && !creating && (
            <OptionRow icon={Sparkles} label={`New collection: ${suggestion}`} note="Suggested for this Reel" dashed disabled={busy} onClick={async () => { const message = await create(suggestion); if (message) setError(message); }} />
          )}
          {creating ? (
            <NewCollectionForm onCreate={create} onCancel={() => setCreating(false)} />
          ) : state.collections.length < COLLECTION_LIMIT && (
            <OptionRow icon={Plus} label="New collection" disabled={busy} onClick={() => setCreating(true)} />
          )}
        </div>
      )}
    </Sheet>
  );
}

/** Saved Reels: All saved and your collections, with search, renaming and moving. */
export function ReelSavedPanel({ userId, onBack, onOpenReel, onSavedChange }) {
  const [state, setState] = useState({ status: 'loading', reels: [], collections: [], error: '' });
  const [selected, setSelected] = useState('all');
  const [query, setQuery] = useState('');
  const [moving, setMoving] = useState(null);
  const [manage, setManage] = useState(null);
  const [creating, setCreating] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchSavedReels(userId), listCollections(userId)]).then(([saved, list]) => {
      if (cancelled) return;
      if (saved.error) {
        setState({ status: 'error', reels: [], collections: [], error: userError('Your saved Reels could not load.', saved.error) });
        return;
      }
      setState({ status: 'ready', reels: saved.reels, collections: list.error ? [] : list.collections, error: '' });
    });
    return () => { cancelled = true; };
  }, [userId, reloadToken]);

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);
  const collection = state.collections.find((item) => item.id === selected) || null;
  const activeId = collection ? collection.id : 'all';
  const counts = useMemo(() => {
    const map = new Map();
    for (const reel of state.reels) if (reel.collection_id) map.set(reel.collection_id, (map.get(reel.collection_id) || 0) + 1);
    return map;
  }, [state.reels]);
  const names = useMemo(() => new Map(state.collections.map((item) => [item.id, item.name])), [state.collections]);
  const shown = state.reels.filter((reel) => (activeId === 'all' || reel.collection_id === activeId)
    && reelMatches(reel, query, names.get(reel.collection_id) || ''));

  const create = async (name) => {
    const { collection: made, error } = await createCollection(name);
    if (error) return userError('That collection could not be created.', error);
    setCreating(false);
    setState((current) => ({ ...current, collections: [...current.collections, made] }));
    setSelected(made.id);
    return '';
  };

  const chip = (id, label, count) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={activeId === id}
      onClick={() => setSelected(id)}
      className={`h-8 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${activeId === id ? 'bg-[#2563EB] text-white' : 'border border-white/[0.08] bg-white/[0.06] text-cp-ink'} cp-hit`}
    >
      {label} <span className={activeId === id ? 'text-white/75' : 'text-cp-faint'}>{count}</span>
    </button>
  );

  return (
    <ReelPanel
      title={collection ? collection.name : 'Saved'}
      label="Saved Reels"
      onBack={onBack}
      actions={collection && (
        <button type="button" onClick={() => setManage({ collection, name: collection.name, confirm: false, busy: false, error: '' })} aria-label={`Edit ${collection.name}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-cp-ink active:bg-white/[0.06] cp-hit">
          <MoreHorizontal size={20} />
        </button>
      )}
    >
      <div className="space-y-3 px-3 pt-3">
        <SearchField value={query} onChange={setQuery} placeholder="Search saved Reels" />
        <div role="tablist" aria-label="Collections" className="native-scrollbar-hidden -mx-3 flex gap-1.5 overflow-x-auto px-3">
          {chip('all', 'All saved', state.reels.length)}
          {state.collections.map((item) => chip(item.id, item.name, counts.get(item.id) || 0))}
          {state.status === 'ready' && state.collections.length < COLLECTION_LIMIT && (
            <button type="button" onClick={() => setCreating(true)} aria-label="New collection" className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-dashed border-white/[0.16] px-3 text-[13px] font-semibold text-cp-sub cp-hit">
              <Plus size={14} aria-hidden /> New
            </button>
          )}
        </div>
        {creating && <NewCollectionForm onCreate={create} onCancel={() => setCreating(false)} />}
      </div>

      {state.status === 'loading' && (
        <SkeletonGroup label="Loading saved Reels" className="grid grid-cols-3 gap-1.5 p-3">
          {[0, 1, 2, 3, 4, 5].map((item) => <Skeleton key={item} className="aspect-[9/16] rounded-xl" />)}
        </SkeletonGroup>
      )}
      {state.status === 'error' && (
        <div role="alert" className="px-6 py-12 text-center">
          <p className="m-0 text-sm text-rose-300">{state.error}</p>
          <button type="button" onClick={reload} className={`${ui.secondary} mt-4 h-10 px-5 text-sm cp-hit`}>Try again</button>
        </div>
      )}
      {state.status === 'ready' && shown.length === 0 && (
        query.trim()
          ? <EmptyState icon={Bookmark} title="No matches" description={`No saved Reels match “${query.trim()}”.`} />
          : collection
            ? <EmptyState icon={Folder} title={`Nothing in ${collection.name} yet`} description="Tap the folder button on a saved Reel, or choose Save to collection on any Reel." />
            : <EmptyState icon={Bookmark} title="Nothing saved yet" description="Tap Save on a Reel to keep it here. Sort them into collections like Travel or Food spots." />
      )}
      {shown.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-3 gap-1.5 p-3" aria-label="Saved Reels">
          {shown.map((reel) => (
            <li key={reel.id}>
              <ReelTile
                reel={reel}
                onOpen={onOpenReel}
                corner={(
                  <button
                    type="button"
                    onClick={() => setMoving(reel)}
                    aria-label={`Move to a collection${names.get(reel.collection_id) ? `, now in ${names.get(reel.collection_id)}` : ''}`}
                    className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white active:scale-90 cp-hit"
                  >
                    <FolderInput size={15} />
                  </button>
                )}
              />
            </li>
          ))}
        </ul>
      )}

      {moving && (
        <ReelSaveSheet
          reel={moving}
          userId={userId}
          onSavedChange={onSavedChange}
          onClose={() => { setMoving(null); reload(); }}
        />
      )}

      {manage && (
        <Sheet title={manage.confirm ? `Delete ${manage.collection.name}?` : 'Edit collection'} onClose={() => setManage(null)} busy={manage.busy}>
          {manage.error && <p role="alert" className="m-0 mb-2 text-xs text-rose-300">{manage.error}</p>}
          {manage.confirm ? (
            <>
              <p className="m-0 text-sm text-cp-sub">The collection goes away. Its Reels stay in All saved.</p>
              <div className="mt-5 flex gap-2 pb-2">
                <button type="button" disabled={manage.busy} onClick={() => setManage((current) => ({ ...current, confirm: false }))} className={`${ui.secondary} h-11 flex-1 text-sm`}>Cancel</button>
                <button
                  type="button"
                  disabled={manage.busy}
                  onClick={async () => {
                    setManage((current) => ({ ...current, busy: true, error: '' }));
                    const { error } = await deleteCollection(manage.collection.id);
                    if (error) {
                      setManage((current) => ({ ...current, busy: false, error: userError('The collection could not be deleted.', error) }));
                      return;
                    }
                    setManage(null);
                    setSelected('all');
                    reload();
                  }}
                  className={`${ui.danger} h-11 flex-1 text-sm`}
                >
                  {manage.busy ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </>
          ) : (
            <form
              className="pb-2"
              onSubmit={async (event) => {
                event.preventDefault();
                const name = manage.name.replace(/\s+/g, ' ').trim();
                if (!name || manage.busy) return;
                setManage((current) => ({ ...current, busy: true, error: '' }));
                const { collection: renamed, error } = await renameCollection(manage.collection.id, name);
                if (error) {
                  setManage((current) => ({ ...current, busy: false, error: userError('The collection could not be renamed.', error) }));
                  return;
                }
                setState((current) => ({ ...current, collections: current.collections.map((item) => (item.id === renamed.id ? renamed : item)) }));
                setManage(null);
              }}
            >
              <label className="block">
                <span className={ui.label}>Name</span>
                <input value={manage.name} maxLength={COLLECTION_NAME_MAX} onChange={(event) => setManage((current) => ({ ...current, name: event.target.value }))} className={`${ui.input} mt-1.5`} />
              </label>
              <button type="submit" disabled={manage.busy || !manage.name.trim()} className={`${ui.primary} mt-3 h-11 w-full text-sm`}>{manage.busy ? 'Saving…' : 'Save name'}</button>
              <button type="button" disabled={manage.busy} onClick={() => setManage((current) => ({ ...current, confirm: true }))} className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-rose-300 active:bg-white/[0.06]">
                <Trash2 size={16} aria-hidden /> Delete collection
              </button>
            </form>
          )}
        </Sheet>
      )}
    </ReelPanel>
  );
}
