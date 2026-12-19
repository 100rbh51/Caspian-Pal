// src/ShareTray.jsx
// Bottom social tray for your EXISTING Share modal. Keep your in-app friend DM list above it.
//
// <ShareTray me={user} item={{ id, media_url, media_type: 'image'|'video', caption }} onDone={closeModal} />
import { useState } from 'react';
import { addToMyStory, downloadMedia } from './socialHelpers';

const SHARE_BASE = 'https://caspianpal.me';

export default function ShareTray({ me, item, onDone }) {
  const [note, setNote] = useState('');
  const link = item?.id ? `${SHARE_BASE}/?post=${item.id}` : SHARE_BASE;
  const text = `Check this out on Caspian Pal${item?.caption ? `: ${item.caption}` : ''}`;

  const flash = (m) => {
    setNote(m);
    setTimeout(() => setNote(''), 2000);
  };

  const whatsapp = () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${link}`)}`, '_blank', 'noopener');
  };

  const moreApps = async () => {
    if (!navigator.share) return flash('Sharing is not supported on this device');
    try {
      await navigator.share({ title: 'Caspian Pal', text, url: link });
    } catch (e) {
      /* user cancelled */
    }
  };

  const toStory = async () => {
    if (!item?.media_url) return flash('Nothing to add to a story');
    try {
      await addToMyStory(me.id, item.media_url, item.media_type || 'image');
      flash('Added to your story');
      onDone?.();
    } catch (e) {
      flash(e.message);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const t = document.createElement('textarea');
      t.value = link;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    flash('Link copied');
  };

  const download = async () => {
    if (!item?.media_url) return flash('No media to download');
    try {
      await downloadMedia(item.media_url, `caspianpal-${item.id || 'media'}`);
    } catch {
      window.open(item.media_url, '_blank', 'noopener');
    }
  };

  const actions = [
    { label: 'WhatsApp', icon: '💬', run: whatsapp },
    { label: 'More Apps', icon: '↗️', run: moreApps },
    { label: 'Your Story', icon: '➕', run: toStory },
    { label: 'Copy Link', icon: '🔗', run: copy },
    { label: 'Download', icon: '⬇️', run: download },
  ];

  return (
    <div className="border-t border-gray-100 pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
      <div className="flex gap-4 overflow-x-auto px-4 no-scrollbar">
        {actions.map((a) => (
          <button key={a.label} onClick={a.run} className="flex flex-col items-center gap-1 min-w-[64px]">
            <span className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-xl">{a.icon}</span>
            <span className="text-[11px] text-gray-700">{a.label}</span>
          </button>
        ))}
      </div>
      {note && <p className="text-center text-xs text-gray-500 mt-2">{note}</p>}
    </div>
  );
}
