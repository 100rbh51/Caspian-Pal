// What a profile link (caspianpal.me/@username) shows to someone who isn't signed in: the member's
// name and photo, which is all that can always be seen (caspian_public_profile_card), and a button
// to sign in. profileLink.js keeps the handle so the profile opens right after sign-in.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, UserRound } from 'lucide-react';
import { fetchProfileCard } from './profileLink';
import { safeWebUrl } from './richMessages';

const initialsOf = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((word) => word[0] || '').join('').toUpperCase();

export default function ProfileLinkCard({ supabase, handle, onSignIn, onContinue, onBackToWebsite = null }) {
  // loading, found, missing (nobody active has the handle) or unknown (couldn't check: offline).
  const [state, setState] = useState({ status: 'loading', card: null });

  useEffect(() => {
    let active = true;
    void fetchProfileCard(supabase, handle).then(({ card, error }) => {
      if (!active) return;
      if (error) console.warn('Profile card could not load:', error.message);
      setState({ status: error ? 'unknown' : card ? 'found' : 'missing', card });
    });
    return () => { active = false; };
  }, [supabase, handle]);

  const { status, card } = state;
  const name = card?.full_name || '';
  const photo = safeWebUrl(card?.avatar_url || '');
  const letters = initialsOf(name || handle);

  return (
    <section aria-labelledby="cp-profile-link-title" data-profile-link-card={status} className="cp-welcome-panel flex h-full flex-col bg-cp-bg px-6 text-white">
      {onBackToWebsite && (
        <div className="shrink-0">
          <a
            href="/"
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onBackToWebsite();
            }}
            className="-ml-2 inline-flex h-11 items-center gap-1.5 rounded-full px-2 text-[14px] font-semibold text-cp-sub transition-colors duration-150 hover:text-white"
          >
            <ArrowLeft size={17} strokeWidth={2} aria-hidden />
            Back to website
          </a>
        </div>
      )}

      <div className="native-scrollbar-hidden flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="my-auto flex flex-col items-center py-4 text-center">
          {status === 'loading' ? (
            <div role="status" aria-label="Loading profile" className="flex flex-col items-center">
              <span aria-hidden className="cp-skeleton block size-28 rounded-full" />
              <span aria-hidden className="cp-skeleton mt-5 block h-7 w-44 rounded-lg" />
              <span aria-hidden className="cp-skeleton mt-2 block h-4 w-28 rounded-md" />
            </div>
          ) : status === 'missing' ? (
            <>
              <span aria-hidden className="flex size-28 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub">
                <UserRound size={44} strokeWidth={1.6} />
              </span>
              <h1 id="cp-profile-link-title" className="mt-5 text-[24px] font-extrabold leading-tight tracking-tight text-white">This profile isn’t available</h1>
              <p className="mt-2 max-w-[300px] text-[15px] leading-relaxed text-cp-sub">No active account has the username {handle}. It may have changed.</p>
            </>
          ) : (
            <>
              <span aria-hidden className="flex size-28 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-[#2563EB]/15 text-[34px] font-extrabold text-cp-link shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                {photo ? <img src={photo} alt="" decoding="async" className="h-full w-full object-cover" /> : letters || <UserRound size={44} strokeWidth={1.6} />}
              </span>
              <h1 id="cp-profile-link-title" className="mt-5 max-w-full truncate text-[26px] font-extrabold leading-tight tracking-tight text-white">{name || handle}</h1>
              {name && <p data-profile-link-username="" className="mt-1 text-[15px] text-cp-sub">{handle}</p>}
              <p className="mt-4 max-w-[300px] text-[15px] leading-relaxed text-cp-sub">
                {status === 'unknown' ? 'This profile couldn’t load right now. Sign in to see it.' : 'Sign in to see the full profile, follow and send a message.'}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="mt-4 shrink-0 space-y-2">
        {status !== 'missing' && (
          <button
            type="button"
            data-profile-link-sign-in=""
            disabled={status === 'loading'}
            onClick={onSignIn}
            className="flex h-14 w-full items-center justify-center rounded-2xl bg-[#2563EB] text-base font-bold text-white transition-[transform,background-color] duration-150 hover:bg-[#1D4ED8] active:scale-[0.98] disabled:opacity-60"
          >
            Sign in to follow & message
          </button>
        )}
        <button
          type="button"
          data-profile-link-continue=""
          onClick={onContinue}
          className={status === 'missing'
            ? 'flex h-14 w-full items-center justify-center rounded-2xl bg-[#2563EB] text-base font-bold text-white transition-[transform,background-color] duration-150 hover:bg-[#1D4ED8] active:scale-[0.98]'
            : 'flex h-11 w-full items-center justify-center rounded-full text-sm font-semibold text-cp-sub transition-colors duration-150 hover:text-white'}
        >
          {status === 'missing' ? 'Open Caspian Pal' : 'What is Caspian Pal?'}
        </button>
      </div>
    </section>
  );
}
