// The bottom bar of every chat (direct messages, group chats and travel communities): a round camera
// button, the message box, and inside the pill Attach, Emoji and a mic that turns into Send once there
// is something to send. A photo, video or document that was picked, taken or pasted waits above the bar
// with an optional caption. The emoji panel opens below the bar, where the keyboard would be.
//
// The parent owns the attachment grid (so Android back closes it) and asks this bar to open the
// gallery, camera or document picker through the ref: ref.current.pick('gallery' | 'camera' | 'document').
import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Camera, Check, FileText, Loader2, Mic, Paperclip, Send, Smile, Square, Video, X } from 'lucide-react';
import { DOCUMENT_ACCEPT, formatBytes } from './richMessages';

const EMOJI_GROUPS = [
  {
    key: 'smileys', label: 'Smileys', icon: '😀',
    emojis: ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '🙂', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😋', '😛', '😜', '🤪', '🤗', '🤭', '🤔', '🤨', '😐', '😏', '😌', '😴', '🥱', '😎', '🤓', '🥳', '😮', '😲', '🥺', '😢', '😭', '😤', '😡', '🤯', '😱', '🥶', '🥵', '😷', '🤒', '🤠', '🙃', '🫡']
  },
  {
    key: 'people', label: 'Gestures', icon: '👍',
    emojis: ['👍', '👎', '👌', '✌️', '🤞', '🤟', '🤘', '🤙', '👋', '🙌', '👏', '🙏', '🤝', '💪', '👀', '🫶', '✍️', '👆', '👇', '👉', '👈', '☝️', '✋', '🤚', '🧑‍🤝‍🧑', '👯', '🚶', '🏃', '🧗', '🏄', '🚴', '🧘', '🏊', '⛷️', '🧳', '🕺']
  },
  {
    key: 'travel', label: 'Travel', icon: '✈️',
    emojis: ['✈️', '🛫', '🛬', '🚆', '🚄', '🚌', '🚗', '🚕', '🛵', '🏍️', '🚲', '⛴️', '🚢', '🛶', '🚁', '🗺️', '🧭', '📍', '🏔️', '⛰️', '🏕️', '⛺', '🏖️', '🏝️', '🏜️', '🌋', '🗻', '🏞️', '🌅', '🌄', '🌉', '🏙️', '🏰', '🛕', '🕌', '⛩️', '🎒', '🧳', '🎫', '🛂', '⛽', '🚦']
  },
  {
    key: 'nature', label: 'Nature', icon: '🌿',
    emojis: ['🌞', '🌤️', '⛅', '🌧️', '⛈️', '🌩️', '❄️', '☃️', '🌈', '🌊', '🌙', '⭐', '🌟', '🔥', '💧', '🌿', '🌲', '🌴', '🌵', '🌻', '🌸', '🍁', '🍂', '🐘', '🐅', '🐒', '🦚', '🐪', '🐄', '🐕', '🐈', '🦋']
  },
  {
    key: 'food', label: 'Food', icon: '🍕',
    emojis: ['☕', '🍵', '🧋', '🥤', '🍺', '🥂', '🍕', '🍔', '🌮', '🍜', '🍛', '🍚', '🥘', '🍲', '🥗', '🍳', '🥞', '🧇', '🍩', '🍪', '🍰', '🍦', '🍫', '🍿', '🥭', '🍌', '🍉', '🍇', '🍓', '🥥', '🌶️', '🧁']
  },
  {
    key: 'symbols', label: 'Symbols', icon: '❤️',
    emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '❣️', '💕', '💯', '✨', '🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '📸', '🎵', '🎶', '💬', '💭', '✅', '❌', '⚠️', '❓', '❗', '💤', '🆗', '🆒']
  }
];

const KIND_LABELS = { image: 'Photo', video: 'Video', audio: 'Voice note', document: 'Document' };

/** The photo, video or document waiting to be sent, with its name and size. */
function PendingAttachment({ pending, extra, disabled, onClear }) {
  const { file, kind } = pending;
  const preview = useMemo(() => (kind === 'image' ? URL.createObjectURL(file) : ''), [file, kind]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const Icon = kind === 'video' ? Video : kind === 'audio' ? Mic : FileText;
  return (
    <div data-pending-media={kind} className="mb-1.5 flex items-center gap-2.5 rounded-2xl bg-zinc-900 px-2.5 py-2 text-xs text-zinc-300">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-zinc-800 text-zinc-300">
        {preview ? <img decoding="async" src={preview} alt="" data-pending-preview="" className="h-full w-full object-cover" /> : <Icon size={20} aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-zinc-200">{KIND_LABELS[kind] || 'File'} ready to send</span>
        <span className="block truncate text-zinc-500">{[file.name, formatBytes(file.size)].filter(Boolean).join(' · ')}</span>
      </span>
      {extra}
      <button type="button" disabled={disabled} onClick={onClear} aria-label="Remove attachment" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 disabled:opacity-40 cp-hit"><X size={16} /></button>
    </div>
  );
}

/** A compact emoji grid in groups; tapping one types it into the message. */
function EmojiPanel({ onPick }) {
  const [groupKey, setGroupKey] = useState(EMOJI_GROUPS[0].key);
  const group = EMOJI_GROUPS.find((item) => item.key === groupKey) || EMOJI_GROUPS[0];
  return (
    <div data-emoji-picker="" role="dialog" aria-label="Emoji" className="cp-fade-in mt-1.5 overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-900">
      <div role="tablist" aria-label="Emoji groups" className="flex border-b border-white/[0.06] px-1">
        {EMOJI_GROUPS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={item.key === group.key}
            aria-label={item.label}
            onClick={() => setGroupKey(item.key)}
            className={`flex h-10 flex-1 items-center justify-center border-b-2 text-[19px] leading-none transition-opacity ${item.key === group.key ? 'border-[#3B82F6] opacity-100' : 'border-transparent opacity-55 hover:opacity-90'}`}
          >
            {item.icon}
          </button>
        ))}
      </div>
      <div key={group.key} role="tabpanel" aria-label={group.label} className="native-scrollbar-hidden grid h-[188px] grid-cols-8 content-start gap-0.5 overflow-y-auto p-1.5">
        {group.emojis.map((emoji) => (
          <button
            key={emoji}
            type="button"
            data-emoji={emoji}
            aria-label={emoji}
            onClick={() => onPick(emoji)}
            className="flex h-10 items-center justify-center rounded-lg text-[24px] leading-none transition hover:bg-white/[0.06] active:scale-90"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

const iconButton = 'cp-hit flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-300 transition hover:bg-white/10 active:scale-90';

export default function ChatComposer({
  ref,
  value,
  onChange,
  onSubmit,
  placeholder = 'Message…',
  ariaLabel = 'Message',
  maxLength = 2000,
  inputRef: externalInputRef = null,
  canSend = false,
  sending = false,
  editing = false,
  recording = false,
  onToggleRecording = null,
  pending = null,
  pendingExtra = null,
  onClearPending = null,
  onFile = null,
  onOpenAttachments = null,
  onBlur = null
}) {
  const ownInputRef = useRef(null);
  const inputRef = externalInputRef || ownInputRef;
  const cameraRef = useRef(null);
  const galleryRef = useRef(null);
  const documentRef = useRef(null);
  const caretRef = useRef(null);
  const [emojiOpen, setEmojiOpen] = useState(false);

  useImperativeHandle(ref, () => ({
    pick: (kind) => {
      const input = kind === 'camera' ? cameraRef.current : kind === 'document' ? documentRef.current : galleryRef.current;
      input?.click();
    },
    // For Android back: closes the emoji panel if it is open (true), else does nothing (false).
    closePanel: () => {
      if (!emojiOpen) return false;
      setEmojiOpen(false);
      return true;
    }
  }), [emojiOpen]);

  // Escape closes the emoji panel before anything below it sees the key.
  useEffect(() => {
    if (!emojiOpen) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      setEmojiOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [emojiOpen]);

  const takeFile = (event, source) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onFile?.(file, source);
  };

  // A copied image pasted into the box waits above it like a picked photo.
  const handlePaste = (event) => {
    if (!onFile || editing) return;
    const data = event.clipboardData;
    if (!data) return;
    const fromItems = [...(data.items || [])]
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .find(Boolean);
    const image = fromItems || [...(data.files || [])].find((file) => file.type.startsWith('image/'));
    if (!image) return;
    event.preventDefault();
    const extension = (image.type.split('/')[1] || 'png').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'png';
    const named = !image.name || /^image\.\w+$/i.test(image.name)
      ? new File([image], `pasted-image-${Date.now()}.${extension}`, { type: image.type })
      : image;
    onFile(named, 'paste');
  };

  const rememberCaret = (event) => {
    caretRef.current = [event.target.selectionStart, event.target.selectionEnd];
  };

  // Types the emoji where the cursor was, without opening the keyboard.
  const insertEmoji = (emoji) => {
    const text = value || '';
    const [start, end] = caretRef.current || [text.length, text.length];
    const from = Math.min(Number.isInteger(start) ? start : text.length, text.length);
    const to = Math.min(Math.max(Number.isInteger(end) ? end : from, from), text.length);
    const next = `${text.slice(0, from)}${emoji}${text.slice(to)}`;
    if (next.length > maxLength) return;
    caretRef.current = [from + emoji.length, from + emoji.length];
    onChange(next);
  };

  const toggleEmoji = () => {
    if (emojiOpen) inputRef.current?.focus();
    else inputRef.current?.blur();
    setEmojiOpen(!emojiOpen);
  };

  const showMic = !editing && typeof onToggleRecording === 'function';
  const sendShown = canSend || editing || !showMic;

  return (
    <>
      {pending && !editing && <PendingAttachment pending={pending} extra={pendingExtra} disabled={sending} onClear={() => onClearPending?.()} />}
      {onFile && (
        <>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" data-composer-input="camera" onChange={(event) => takeFile(event, 'camera')} />
          <input ref={galleryRef} type="file" accept="image/*,video/*" className="hidden" data-composer-input="gallery" onChange={(event) => takeFile(event, 'gallery')} />
          <input ref={documentRef} type="file" accept={DOCUMENT_ACCEPT} className="hidden" data-composer-input="document" onChange={(event) => takeFile(event, 'document')} />
        </>
      )}
      <form
        data-chat-composer="true"
        onSubmit={onSubmit}
        className="flex min-h-[48px] items-center gap-1 rounded-full border border-white/[0.08] bg-zinc-900 py-1 pl-1 pr-1"
      >
        {!editing && onFile && (
          <button type="button" data-composer-camera="" aria-label="Take a photo" onClick={() => cameraRef.current?.click()} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2563EB] text-white transition-transform active:scale-90 cp-hit">
            <Camera size={18} />
          </button>
        )}
        <input
          ref={inputRef}
          value={value}
          maxLength={maxLength}
          aria-label={ariaLabel}
          enterKeyHint="send"
          onChange={(event) => {
            rememberCaret(event);
            onChange(event.target.value);
          }}
          onSelect={rememberCaret}
          onFocus={() => { if (emojiOpen) setEmojiOpen(false); }}
          onBlur={onBlur || undefined}
          onPaste={handlePaste}
          placeholder={placeholder}
          className={`h-9 min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none placeholder:text-zinc-500 ${editing || !onFile ? 'pl-3' : 'pl-1.5'}`}
        />
        <span className="flex shrink-0 items-center gap-2">
          {!editing && typeof onOpenAttachments === 'function' && (
            <button type="button" data-attach-button="" aria-label="Attach" aria-haspopup="dialog" onClick={() => { setEmojiOpen(false); onOpenAttachments(); }} className={iconButton}>
              <Paperclip size={20} />
            </button>
          )}
          <button type="button" data-emoji-button="" aria-label={emojiOpen ? 'Close emoji' : 'Emoji'} aria-expanded={emojiOpen} onClick={toggleEmoji} className={`${iconButton} ${emojiOpen ? 'text-[#60A5FA]' : ''}`}>
            <Smile size={20} />
          </button>
          {/* The mic and Send share one spot; Send grows in when there is something to send. Send stays
              in the page while hidden, so a finished voice note can submit through it. */}
          <span className="relative h-9 w-9 shrink-0">
            {showMic && (
              <button
                type="button"
                data-mic-button=""
                aria-label={recording ? 'Stop voice note' : 'Record voice note'}
                aria-hidden={sendShown || undefined}
                tabIndex={sendShown ? -1 : 0}
                onClick={() => onToggleRecording()}
                className={`cp-hit absolute inset-0 flex items-center justify-center rounded-full transition-[transform,opacity,background-color] duration-200 ${sendShown ? 'pointer-events-none scale-50 opacity-0' : 'scale-100 opacity-100'} ${recording ? 'animate-pulse bg-rose-600 text-white' : 'text-zinc-300 hover:bg-white/10'}`}
              >
                {recording ? <Square size={14} fill="currentColor" /> : <Mic size={20} />}
              </button>
            )}
            <button
              type="submit"
              data-message-submit={editing ? undefined : 'true'}
              disabled={!canSend || (sending && !editing)}
              aria-label={editing ? 'Save edit' : 'Send message'}
              aria-hidden={!sendShown || undefined}
              tabIndex={sendShown ? 0 : -1}
              className={`cp-hit absolute inset-0 flex items-center justify-center rounded-full bg-[#2563EB] text-white transition-[transform,opacity] duration-200 active:scale-90 disabled:opacity-40 ${sendShown ? 'scale-100 opacity-100' : 'pointer-events-none scale-50 !opacity-0'}`}
            >
              {sending && !editing ? <Loader2 size={17} className="animate-spin" /> : editing ? <Check size={18} /> : <Send size={17} />}
            </button>
          </span>
        </span>
      </form>
      {emojiOpen && <EmojiPanel onPick={insertEmoji} />}
    </>
  );
}
