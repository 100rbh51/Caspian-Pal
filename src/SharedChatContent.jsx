// "Shared in this chat", in DM, Group and Community info: three tabs, Media (a grid of photos and
// videos that opens them full screen), Trips & posts (trip cards and shared posts) and Files & links
// (documents and web links), so nobody has to scroll up through the chat to find them. Loads once
// when shown; messages you deleted for yourself or cleared stay out (see sharedContent.js).
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FileText, Image as ImageIcon, Link2, Play, Plane } from 'lucide-react';
import { Skeleton, SkeletonGroup } from './travelUi';
import { MediaLightbox } from './RichMessageParts';
import { tripDates } from './richMessages';
import { fileSize, loadSharedMessages, sharedDate, sortSharedContent } from './sharedContent';

const TABS = [
  { id: 'media', label: 'Media', empty: 'No photos or videos yet.' },
  { id: 'trips', label: 'Trips & posts', empty: 'No trips or posts shared yet.' },
  { id: 'files', label: 'Files & links', empty: 'No documents or links yet.' }
];
const PAGE = 30;

/**
 * `chat`: `{ kind: 'dm', userId, otherId }`, `{ kind: 'group', id }` or `{ kind: 'community', id }`.
 * `isHidden(row)` leaves out messages deleted for you or cleared. `onShowMessage(id)` closes info
 * and jumps to that message in the chat; `onOpenTrip(tripId)` opens a trip.
 */
export default function SharedChatContent({ supabase, chat, isHidden, onShowMessage = null, onOpenTrip = null }) {
  const [tab, setTab] = useState('media');
  const [state, setState] = useState({ status: 'loading', rows: [] });
  const [shown, setShown] = useState(PAGE);
  const [lightbox, setLightbox] = useState(null);
  const { kind = '', id = '', userId = '', otherId = '' } = chat || {};

  useEffect(() => {
    let alive = true;
    void loadSharedMessages(supabase, { kind, id, userId, otherId }).then(({ rows, error }) => {
      if (!alive) return;
      if (error) console.error('Shared media could not load:', error.code ? `${error.code}: ${error.message}` : error.message || error);
      setState({ status: error ? 'error' : 'ready', rows });
    });
    return () => { alive = false; };
  }, [id, kind, otherId, supabase, userId]);

  const content = useMemo(() => sortSharedContent(state.rows, isHidden), [isHidden, state.rows]);
  const items = content[tab];
  const counts = { media: content.media.length, trips: content.trips.length, files: content.files.length };
  const choose = (id) => {
    setTab(id);
    setShown(PAGE);
  };

  const rowClass = 'flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.04] active:bg-white/[0.07]';
  const iconTile = (Icon) => (
    <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2563EB]/15 text-cp-link"><Icon size={18} strokeWidth={2} /></span>
  );

  return (
    <section aria-label="Shared in this chat" data-shared-content={state.status} className="mx-4 mt-5 overflow-hidden rounded-2xl border border-white/[0.06] bg-cp-card">
      <div role="tablist" aria-label="Shared in this chat" className="flex border-b border-white/[0.06] px-1">
        {TABS.map((option) => {
          const active = option.id === tab;
          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              id={`shared-tab-${option.id}`}
              aria-selected={active}
              aria-controls="shared-panel"
              data-shared-tab={option.id}
              onClick={() => choose(option.id)}
              className={`relative flex h-11 min-w-0 flex-1 items-center justify-center gap-1 px-1 text-[13px] font-semibold transition-colors ${active ? 'text-cp-ink' : 'text-cp-sub hover:text-cp-ink'}`}
            >
              <span className="truncate">{option.label}</span>
              {state.status === 'ready' && counts[option.id] > 0 && <span className="shrink-0 text-[11px] font-medium text-cp-faint">{counts[option.id] > 99 ? '99+' : counts[option.id]}</span>}
              {active && <span aria-hidden className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[#2563EB]" />}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id="shared-panel" aria-labelledby={`shared-tab-${tab}`} data-shared-panel={tab}>
        {state.status === 'loading' && (
          <SkeletonGroup label="Loading shared media" className="grid grid-cols-3 gap-1 p-2">
            {[0, 1, 2].map((key) => <Skeleton key={key} className="aspect-square w-full rounded-lg" />)}
          </SkeletonGroup>
        )}
        {state.status === 'error' && <p className="m-0 px-4 py-6 text-center text-sm text-cp-sub">Couldn’t load what was shared. Try again later.</p>}
        {state.status === 'ready' && items.length === 0 && (
          <p data-shared-empty="" className="m-0 px-4 py-6 text-center text-sm text-cp-faint">{TABS.find((option) => option.id === tab).empty}</p>
        )}

        {state.status === 'ready' && tab === 'media' && items.length > 0 && (
          <ul className="m-0 grid list-none grid-cols-3 gap-1 p-2">
            {items.slice(0, shown).map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  data-shared-media={item.type}
                  aria-label={`${item.type === 'video' ? 'Video' : 'Photo'} from ${sharedDate(item.created_at)}`}
                  onClick={() => setLightbox({ url: item.url, type: item.type })}
                  className="relative block aspect-square w-full overflow-hidden rounded-lg bg-zinc-800"
                >
                  {item.type === 'video'
                    ? <video src={item.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                    : <img src={item.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                  {item.type === 'video' && (
                    <span aria-hidden className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-[#fff]"><Play size={12} fill="currentColor" /></span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}

        {state.status === 'ready' && tab === 'trips' && items.length > 0 && (
          <ul className="m-0 list-none py-1">
            {items.slice(0, shown).map((item) => {
              const dates = item.kind === 'trip' ? tripDates(item.trip) : '';
              const openTrip = item.kind === 'trip' && typeof onOpenTrip === 'function';
              const action = openTrip ? () => onOpenTrip(item.trip.id) : typeof onShowMessage === 'function' ? () => onShowMessage(item.id) : null;
              const body = (
                <>
                  {iconTile(item.kind === 'trip' ? Plane : ImageIcon)}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-cp-ink">{item.kind === 'trip' ? item.trip.title : 'Shared post'}</span>
                    <span className="block truncate text-xs text-cp-sub">
                      {item.kind === 'trip' ? [item.trip.destination, dates].filter(Boolean).join(' · ') || 'Trip' : `Shared ${sharedDate(item.created_at)}`}
                    </span>
                  </span>
                  {action && <ChevronRight size={17} aria-hidden className="shrink-0 text-zinc-600" />}
                </>
              );
              return (
                <li key={item.id} data-shared-item={item.kind}>
                  {action ? <button type="button" onClick={action} className={rowClass}>{body}</button> : <div className={rowClass}>{body}</div>}
                </li>
              );
            })}
          </ul>
        )}

        {state.status === 'ready' && tab === 'files' && items.length > 0 && (
          <ul className="m-0 list-none py-1">
            {items.slice(0, shown).map((item) => (
              <li key={item.id} data-shared-item={item.kind}>
                <a href={item.kind === 'file' ? item.file.url : item.url} target="_blank" rel="noopener noreferrer" className={rowClass}>
                  {iconTile(item.kind === 'file' ? FileText : Link2)}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-cp-ink">{item.kind === 'file' ? item.file.name : item.host}</span>
                    <span className="block truncate text-xs text-cp-sub">
                      {item.kind === 'file'
                        ? [item.file.ext ? item.file.ext.toUpperCase() : 'Document', fileSize(item.file.size), sharedDate(item.created_at)].filter(Boolean).join(' · ')
                        : item.url.replace(/^https?:\/\//i, '')}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}

        {state.status === 'ready' && items.length > shown && (
          <button type="button" onClick={() => setShown((count) => count + PAGE)} className="flex h-11 w-full items-center justify-center border-t border-white/[0.06] text-sm font-semibold text-cp-link">
            Show more
          </button>
        )}
      </div>

      {lightbox && <MediaLightbox media={lightbox} onClose={() => setLightbox(null)} />}
    </section>
  );
}
