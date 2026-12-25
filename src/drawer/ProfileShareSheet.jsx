import React, { useEffect, useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';
import QRCode from 'qrcode';
import { Sheet, Skeleton, TravellerAvatar, VerifiedBadge } from '../travelUi';
import { ui } from '../travelTheme';
import { useBackLayer } from '../backStack';
import { shareWithDevice } from '../deviceShare';

const profileLinkFor = (username) => (username ? `https://caspianpal.me/@${encodeURIComponent(username)}` : '');

/** Your profile as a QR code and a link to copy or share. */
export default function ProfileShareSheet({ profile, onClose, onToast }) {
  const username = profile?.username || '';
  const link = profileLinkFor(username);
  const [qr, setQr] = useState({ link: '', url: '', failed: false });
  const [copied, setCopied] = useState(false);
  useBackLayer(true, onClose);

  useEffect(() => {
    if (!link) return undefined;
    let active = true;
    QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 1, width: 440, color: { dark: '#09090B', light: '#ffffff' } })
      .then((url) => { if (active) setQr({ link, url, failed: false }); })
      .catch(() => { if (active) setQr({ link, url: '', failed: true }); });
    return () => { active = false; };
  }, [link]);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      onToast?.('Could not copy the link. Long-press it to copy instead.', 'error');
    }
  };
  const share = async () => {
    try {
      const result = await shareWithDevice({ title: `${username} on Caspian Pal`, text: `Travel with me on Caspian Pal: ${username}`, url: link, dialogTitle: 'Share your profile' });
      if (result === 'unavailable') await copy();
    } catch {
      onToast?.('Sharing did not work. Copy the link instead.', 'error');
    }
  };
  const ready = qr.link === link && qr.url;

  return (
    <Sheet title="Share your profile" onClose={onClose}>
      {!link ? (
        <p className="m-0 py-6 text-center text-sm text-cp-sub">Add a username in Edit profile to get a profile link.</p>
      ) : (
        <div className="flex flex-col items-center pb-2 pt-1 text-center">
          <div className="flex items-center gap-2.5">
            <TravellerAvatar profile={profile} size="h-10 w-10" />
            <span className="min-w-0 text-left">
              <span className="flex items-center gap-1 text-[15px] font-bold leading-tight"><span className="truncate">{profile?.full_name || username}</span><VerifiedBadge verified={profile?.is_verified} size={14} /></span>
              <span className="block truncate text-xs text-cp-sub">{username}</span>
            </span>
          </div>
          <div className="mt-4 rounded-2xl bg-white p-3 shadow-[0_6px_20px_rgba(0,0,0,0.25)]" data-profile-qr="">
            {ready
              ? <img src={qr.url} alt={`QR code for ${username}'s profile`} className="block h-[200px] w-[200px]" />
              : qr.failed
                ? <p className="m-0 flex h-[200px] w-[200px] items-center justify-center px-4 text-xs text-zinc-600">The QR code could not be made. The link below still works.</p>
                : <Skeleton className="h-[200px] w-[200px] rounded-lg bg-zinc-200" />}
          </div>
          <p className="m-0 mt-3 max-w-full select-all break-all text-[13px] font-semibold text-cp-ink">{link.replace('https://', '')}</p>
          <p className="m-0 mt-1 text-xs text-cp-sub">Scan with a phone camera to open your profile.</p>
          <div className="mt-5 grid w-full grid-cols-2 gap-2">
            <button type="button" onClick={() => void copy()} className={`${ui.secondary} h-11 text-sm`}>
              {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied ? 'Copied' : 'Copy link'}
            </button>
            <button type="button" onClick={() => void share()} className={`${ui.primary} h-11 text-sm`}><Share2 size={16} aria-hidden />Share</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
