// "Theme & wallpaper": a bubble colour for your own messages and a photo from the gallery behind
// the chat (with a dim for readability), both previewed on sample messages, then set for this chat
// or for all chats; or taken away again. Opened from a chat's ••• menu and from its info screen.
// Everything stays on this device (see chatWallpaper.js).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ImagePlus, Loader2, X } from 'lucide-react';
import { APP_FRAME } from './appFrame';
import { ui } from './travelTheme';
import { SheetHandle } from './travelUi';
import { useSheetDrag } from './useSheetDrag';
import {
  BUBBLE_THEMES, WALLPAPER_DIM_DEFAULT, WALLPAPER_DIM_MAX, bubbleThemeLabel, followAllChatsTheme, followAllChatsWallpaper,
  hasAnyBubbleTheme, hasAnyWallpaper, prepareWallpaperPhoto, removeChatWallpaper, resetAllWallpapers, saveBubbleTheme, saveWallpaper,
  useChatWallpaper, wallpaperStyle
} from './chatWallpaper';

const textRow = 'flex h-11 w-full items-center justify-center rounded-xl text-sm font-semibold transition-colors hover:bg-white/[0.05] disabled:opacity-40';

export default function ChatWallpaperSheet({ userId, chatKey, onClose, onToast = null }) {
  const { settings, active, url, theme: savedTheme } = useChatWallpaper(userId, chatKey);
  // The bubble colour picked here (shown in the preview until it is set).
  const [theme, setTheme] = useState(savedTheme.id);
  // A photo just chosen here: { blob, thumb, width, height, url }.
  const [photo, setPhoto] = useState(null);
  const [dim, setDim] = useState(() => (active ? active.dim : WALLPAPER_DIM_DEFAULT));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef(null);
  const panelRef = useRef(null);
  const scrimRef = useRef(null);
  const dragProps = useSheetDrag(panelRef, { onClose, disabled: Boolean(busy), scrimRef });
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
  const themeChanged = theme !== savedTheme.id;
  const preview = photo ? wallpaperStyle({ dim, thumb: photo.thumb }, photo.url, dim) : wallpaperStyle(active, url, dim);
  const status = photo || themeChanged ? 'Preview: choose where to use it.'
    : active?.scope === 'chat' ? 'This chat has its own wallpaper.'
      : active ? 'This chat uses the wallpaper for all chats.'
        : own?.none ? 'This chat uses the default background.' : 'Pick a bubble colour or a photo from your gallery.';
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

  // What "Set for this chat" or "Set for all chats" changes: the colour when it was changed here (or
  // a chat's own colour goes to all chats), the wallpaper when a photo was chosen or dimmed (or it
  // moves between this chat and all chats). Changing only the colour leaves the wallpaper alone.
  const plan = (scope) => ({
    colour: themeChanged || (savedTheme.scope !== 'default' && savedTheme.scope !== scope),
    wallpaper: Boolean(photo) || Boolean(active && (dim !== active.dim || (!themeChanged && active.scope !== scope)))
  });
  const apply = async (scope) => {
    const { colour: setColour, wallpaper: setWallpaper } = plan(scope);
    if (busy || (!setWallpaper && !setColour)) return;
    setBusy(scope);
    setError('');
    try {
      if (setColour) saveBubbleTheme(userId, { scope, chatKey, theme });
      if (setWallpaper) {
        await saveWallpaper(userId, {
          scope, chatKey, photo, image: photo ? '' : active.image, thumb: photo ? '' : active.thumb, dim
        });
      }
      const what = setWallpaper && setColour ? 'Theme and wallpaper' : setWallpaper ? 'Wallpaper' : 'Bubble colour';
      done(`${what} set for ${scope === 'all' ? 'all chats' : 'this chat'}.`);
    } catch (saveError) {
      setError(saveError?.message || 'This could not be saved.');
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
      <div ref={scrimRef} data-sheet-backdrop="true" className="cp-fade-in absolute inset-0 bg-black/60" onClick={() => { if (!busy) onClose(); }} />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Theme and wallpaper"
        data-bubble-theme={theme}
        className="cp-sheet-up relative box-border max-h-[min(82dvh,82%)] w-full overflow-y-auto overscroll-contain rounded-t-[22px] bg-cp-card px-5 text-cp-ink shadow-[0_-1px_0_var(--cp-line),0_-12px_32px_rgba(0,0,0,0.35)]"
        style={{ paddingBottom: 'max(0.75rem, var(--cp-safe-bottom))' }}
      >
        <div data-sheet-grab="" {...dragProps} className="-mx-5 touch-none select-none pb-1 pt-2"><SheetHandle /></div>
        <div className="mt-2 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-lg font-bold tracking-[-0.02em]">Theme & wallpaper</h2>
            <p className="m-0 mt-0.5 text-xs text-cp-sub" data-wallpaper-status="">{status}</p>
          </div>
          <button type="button" aria-label="Close" disabled={Boolean(busy)} onClick={onClose} className="-mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-cp-sub hover:bg-white/10 disabled:opacity-40 cp-hit"><X size={19} /></button>
        </div>

        <div data-wallpaper-preview={photo ? 'new' : active ? active.scope : 'none'} className="relative mt-3 h-[220px] overflow-hidden rounded-2xl border border-white/[0.08] bg-black" style={preview}>
          <div aria-hidden className="flex h-full flex-col justify-end gap-1.5 p-3">
            <span className="max-w-[80%] self-start rounded-[18px] rounded-bl-md bg-zinc-800 px-3 py-1.5 text-[13px] leading-snug text-zinc-100">Reached Manali. The view is unreal.</span>
            <span className="cp-bubble-mine max-w-[80%] self-end rounded-[18px] rounded-br-md px-3 py-1.5 text-[13px] leading-snug">
              <span className="mb-1 block border-l-2 border-white/60 pl-2 text-[11px] text-white/80">Reached Manali. The view is unreal.</span>
              Save me a window seat on the bus.
            </span>
            <span className="max-w-[80%] self-start rounded-[18px] rounded-bl-md bg-zinc-800 px-3 py-1.5 text-[13px] leading-snug text-zinc-100">Done. Leaving at 6.</span>
          </div>
          {busy === 'photo' && (
            <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-black/55 text-sm font-semibold text-[#fff]">
              <Loader2 size={18} className="animate-spin" /> Preparing photo…
            </div>
          )}
        </div>

        <h3 className="m-0 mt-4 text-[13px] font-bold text-cp-ink">Bubble colour</h3>
        <div role="radiogroup" aria-label="Bubble colour" data-bubble-themes="" className="mt-2 grid grid-cols-6 gap-1">
          {BUBBLE_THEMES.map((option) => {
            const chosen = option.id === theme;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={chosen}
                aria-label={option.label}
                data-bubble-theme-option={option.id}
                disabled={Boolean(busy)}
                onClick={() => setTheme(option.id)}
                className="flex min-w-0 flex-col items-center gap-1 rounded-xl py-1 transition active:scale-95 disabled:opacity-40 cp-hit"
              >
                <span aria-hidden className={`flex h-9 w-9 items-center justify-center rounded-full ring-offset-2 ring-offset-cp-card ${chosen ? 'ring-2 ring-cp-ink' : ''}`} style={{ backgroundColor: option.swatch }}>
                  {chosen && <Check size={16} strokeWidth={3} className="text-[#fff]" />}
                </span>
                <span className={`w-full truncate text-center text-[10px] leading-tight ${chosen ? 'font-semibold text-cp-ink' : 'text-cp-sub'}`}>{option.short || option.label}</span>
              </button>
            );
          })}
        </div>

        <h3 className="m-0 mt-4 text-[13px] font-bold text-cp-ink">Wallpaper</h3>
        <button type="button" data-wallpaper-choose="" disabled={Boolean(busy)} onClick={() => inputRef.current?.click()} className={`${ui.secondary} mt-2 h-11 w-full text-sm`}>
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
          <button type="button" data-wallpaper-set="chat" disabled={Boolean(busy) || !(plan('chat').colour || plan('chat').wallpaper)} onClick={() => void apply('chat')} className="flex h-11 items-center justify-center rounded-xl bg-[#2563EB] text-sm font-bold text-[#fff] transition active:scale-[0.97] disabled:opacity-40">
            {busy === 'chat' ? 'Saving…' : 'Set for this chat'}
          </button>
          <button type="button" data-wallpaper-set="all" disabled={Boolean(busy) || !(plan('all').colour || plan('all').wallpaper)} onClick={() => void apply('all')} className={`${ui.secondary} h-11 text-sm`}>
            {busy === 'all' ? 'Saving…' : 'Set for all chats'}
          </button>
        </div>
        <p className="m-0 mt-2 text-center text-[11px] leading-snug text-cp-faint">Chats with their own colour or wallpaper keep it. Themes stay on this device.</p>

        {(active || (own?.none && settings.all) || hasAnyWallpaper(settings) || savedTheme.scope === 'chat' || hasAnyBubbleTheme(settings)) && (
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
            {savedTheme.scope === 'chat' && settings.themes.all && (
              <button type="button" data-theme-follow="" disabled={Boolean(busy)} onClick={() => run(() => followAllChatsTheme(userId, chatKey), `This chat uses ${bubbleThemeLabel(settings.themes.all)} again.`)} className={`${textRow} text-cp-link`}>
                Use the bubble colour for all chats
              </button>
            )}
            {(hasAnyWallpaper(settings) || hasAnyBubbleTheme(settings)) && (
              <button type="button" data-wallpaper-reset="" disabled={Boolean(busy)} onClick={() => run(() => resetAllWallpapers(userId), 'All chats are back to the default look.')} className={`${textRow} text-cp-sub`}>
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
