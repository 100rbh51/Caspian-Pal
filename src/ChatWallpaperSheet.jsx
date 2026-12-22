// "Chat wallpaper": pick a photo from the gallery, see it behind sample messages with a dim for
// readability, then set it for this chat or for all chats; or take a wallpaper away again.
// Opened from a chat's ••• menu and from Group or Community info. Everything stays on this device
// (see chatWallpaper.js).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, Loader2, X } from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { ui } from './travelTheme';
import {
  WALLPAPER_DIM_DEFAULT, WALLPAPER_DIM_MAX, followAllChatsWallpaper, hasAnyWallpaper, prepareWallpaperPhoto,
  removeChatWallpaper, resetAllWallpapers, saveWallpaper, useChatWallpaper, wallpaperStyle
} from './chatWallpaper';

const textRow = 'flex h-11 w-full items-center justify-center rounded-xl text-sm font-semibold transition-colors hover:bg-white/[0.05] disabled:opacity-40';

export default function ChatWallpaperSheet({ userId, chatKey, onClose, onToast = null }) {
  const { settings, active, url } = useChatWallpaper(userId, chatKey);
  // A photo just chosen here: { blob, thumb, width, height, url }.
  const [photo, setPhoto] = useState(null);
  const [dim, setDim] = useState(() => (active ? active.dim : WALLPAPER_DIM_DEFAULT));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef(null);
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    busyRef.current = busy;
    onCloseRef.current = onClose;
  });

  // The chosen photo's preview lives as long as it is shown.
  useEffect(() => () => { if (photo?.url) URL.revokeObjectURL(photo.url); }, [photo]);

  // Escape closes this sheet before anything under it (Group info, the chat).
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!busyRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const own = settings.chats[chatKey];
  const canSet = Boolean(photo || active);
  const preview = photo ? wallpaperStyle({ dim, thumb: photo.thumb }, photo.url, dim) : wallpaperStyle(active, url, dim);
  const status = photo ? 'New photo: choose where to use it.'
    : active?.scope === 'chat' ? 'This chat has its own wallpaper.'
      : active ? 'This chat uses the wallpaper for all chats.'
        : own?.none ? 'This chat uses the default background.' : 'Pick a photo from your gallery.';
  const done = (text) => {
    onToast?.(text);
    onClose();
  };

  const choose = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy) return;
    setBusy('photo');
    setError('');
    try {
      const prepared = await prepareWallpaperPhoto(file);
      setPhoto({ ...prepared, url: URL.createObjectURL(prepared.blob) });
    } catch (prepareError) {
      setError(prepareError?.message || 'This photo could not be opened. Try another one.');
    } finally {
      setBusy('');
    }
  };

  const apply = async (scope) => {
    if (busy || !canSet) return;
    setBusy(scope);
    setError('');
    try {
      await saveWallpaper(userId, {
        scope, chatKey, photo, image: photo ? '' : active.image, thumb: photo ? '' : active.thumb, dim
      });
      done(scope === 'all' ? 'Wallpaper set for all chats.' : 'Wallpaper set for this chat.');
    } catch (saveError) {
      setError(saveError?.message || 'The wallpaper could not be saved.');
      setBusy('');
    }
  };

  const run = (change, text) => {
    try {
      change();
      done(text);
    } catch {
      setError('This device could not save that change.');
    }
  };

  return createPortal(
    <div className={`${APP_FRAME} z-[160] flex items-end`} data-wallpaper-sheet="">
      <div data-sheet-backdrop="true" className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Chat wallpaper"
        className="cp-sheet-up relative max-h-[94%] w-full overflow-y-auto rounded-t-[22px] border border-white/[0.08] bg-cp-card px-5 text-cp-ink shadow-[0_-8px_24px_rgba(0,0,0,0.45)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/20" />
        <div className="mt-2 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-lg font-bold tracking-[-0.02em]">Chat wallpaper</h2>
            <p className="m-0 mt-0.5 text-xs text-cp-sub" data-wallpaper-status="">{status}</p>
          </div>
          <button type="button" aria-label="Close" disabled={Boolean(busy)} onClick={onClose} className="-mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cp-sub hover:bg-white/10 disabled:opacity-40"><X size={19} /></button>
        </div>

        <div data-wallpaper-preview={photo ? 'new' : active ? active.scope : 'none'} className="relative mt-3 h-[220px] overflow-hidden rounded-2xl border border-white/[0.08] bg-black" style={preview}>
          <div aria-hidden className="flex h-full flex-col justify-end gap-1.5 p-3">
            <span className="max-w-[80%] self-start rounded-[18px] rounded-bl-md bg-zinc-800 px-3 py-1.5 text-[13px] leading-snug text-zinc-100">Reached Manali. The view is unreal.</span>
            <span className="max-w-[80%] self-end rounded-[18px] rounded-br-md bg-[#2563EB] px-3 py-1.5 text-[13px] leading-snug text-[#fff]">Save me a window seat on the bus.</span>
            <span className="max-w-[80%] self-start rounded-[18px] rounded-bl-md bg-zinc-800 px-3 py-1.5 text-[13px] leading-snug text-zinc-100">Done. Leaving at 6.</span>
          </div>
          {busy === 'photo' && (
            <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-black/55 text-sm font-semibold text-[#fff]">
              <Loader2 size={18} className="animate-spin" /> Preparing photo…
            </div>
          )}
        </div>

        <button type="button" data-wallpaper-choose="" disabled={Boolean(busy)} onClick={() => inputRef.current?.click()} className={`${ui.secondary} mt-3 h-11 w-full text-sm`}>
          <ImagePlus size={18} aria-hidden /> Choose photo from gallery
        </button>
        <input ref={inputRef} type="file" accept="image/*" data-wallpaper-input="" className="hidden" onChange={(event) => void choose(event)} />

        <label className={`mt-3 flex items-center gap-3 ${canSet ? '' : 'opacity-40'}`}>
          <span className="w-9 text-sm text-cp-sub">Dim</span>
          <input
            type="range"
            min="0"
            max={WALLPAPER_DIM_MAX}
            step="5"
            value={dim}
            disabled={!canSet || Boolean(busy)}
            onChange={(event) => setDim(Number(event.target.value))}
            aria-label="Dim wallpaper"
            aria-valuetext={`${dim}%`}
            data-wallpaper-dim=""
            className="h-6 min-w-0 flex-1 accent-[#2563EB]"
          />
          <span className="w-10 text-right text-sm tabular-nums text-cp-ink" data-wallpaper-dim-value="">{dim}%</span>
        </label>

        {error && <p role="alert" className="m-0 mt-2 text-xs text-rose-300">{error}</p>}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" data-wallpaper-set="chat" disabled={!canSet || Boolean(busy)} onClick={() => void apply('chat')} className="flex h-11 items-center justify-center rounded-xl bg-[#2563EB] text-sm font-bold text-[#fff] transition active:scale-[0.97] disabled:opacity-40">
            {busy === 'chat' ? 'Saving…' : 'Set for this chat'}
          </button>
          <button type="button" data-wallpaper-set="all" disabled={!canSet || Boolean(busy)} onClick={() => void apply('all')} className={`${ui.secondary} h-11 text-sm`}>
            {busy === 'all' ? 'Saving…' : 'Set for all chats'}
          </button>
        </div>
        <p className="m-0 mt-2 text-center text-[11px] leading-snug text-cp-faint">Chats with their own wallpaper keep it. Wallpapers stay on this device.</p>

        {(active || (own?.none && settings.all) || hasAnyWallpaper(settings)) && (
          <div className="mt-2 border-t border-white/[0.06] pt-1">
            {active && (
              <button type="button" data-wallpaper-remove="chat" disabled={Boolean(busy)} onClick={() => run(() => removeChatWallpaper(userId, chatKey), 'This chat is back to the default background.')} className={`${textRow} text-rose-400`}>
                Remove from this chat
              </button>
            )}
            {own?.none && settings.all && (
              <button type="button" data-wallpaper-follow="" disabled={Boolean(busy)} onClick={() => run(() => followAllChatsWallpaper(userId, chatKey), 'This chat uses the wallpaper for all chats again.')} className={`${textRow} text-cp-link`}>
                Use the wallpaper for all chats
              </button>
            )}
            {hasAnyWallpaper(settings) && (
              <button type="button" data-wallpaper-reset="" disabled={Boolean(busy)} onClick={() => run(() => resetAllWallpapers(userId), 'All chats are back to the default background.')} className={`${textRow} text-cp-sub`}>
                Reset all chats to default
              </button>
            )}
          </div>
        )}
      </section>
    </div>,
    document.body
  );
}
