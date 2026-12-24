import React, { useState } from 'react';
import { CheckCircle2, Flag } from 'lucide-react';
import { Sheet } from './travelUi';
import { ui } from './travelTheme';
import { isMissingSchemaError } from './tripUtils';
import { userError } from './userMessages';

const REPORT_REASONS = [
  'Fake profile', 'Harassment or abuse', 'Unsafe behaviour', 'Scam or fraud',
  'Inappropriate content', 'Misleading trip', 'Other'
];
const REEL_REASONS = ['Inappropriate content', 'Harassment or abuse', 'Spam', 'Scam or fraud', 'Unsafe behaviour', 'Other'];

// Report a traveller (reportedUserId), a trip (tripId), a reel (reelId), a post (postId) or a comment
// on a post (commentId). For content the database fills in whose it is. Reports are private to the
// reporter and the Caspian Pal team, and show up in Settings and privacy → Privacy and safety → Report history.
export default function ReportSheet({ supabase, currentUser, reportedUserId = '', tripId = '', reelId = '', postId = '', commentId = '', subject = '', onClose }) {
  const content = Boolean(reelId || postId || commentId);
  const reasons = content ? REEL_REASONS : REPORT_REASONS;
  const [reason, setReason] = useState(content ? 'Inappropriate content' : tripId && !reportedUserId ? 'Misleading trip' : 'Fake profile');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (busy || !currentUser?.id) return;
    setBusy(true);
    setError('');
    const { error: insertError } = await supabase.from('user_reports').insert({
      reporter_id: currentUser.id,
      reported_user_id: content ? null : reportedUserId || null,
      trip_id: tripId || null,
      ...(reelId ? { reel_id: reelId } : {}),
      ...(commentId ? { comment_id: commentId } : postId ? { post_id: postId } : {}),
      reason,
      details: details.trim().slice(0, 1000)
    });
    setBusy(false);
    if (insertError) {
      setError(isMissingSchemaError(insertError)
        ? 'Reporting is not set up on the server yet. Please contact us instead.'
        : userError('Could not send your report.', insertError));
      return;
    }
    setSent(true);
  };

  return (
    <Sheet title={sent ? 'Report sent' : `Report ${subject || (reelId ? 'Reel' : commentId ? 'comment' : postId ? 'post' : tripId && !reportedUserId ? 'trip' : 'traveller')}`} onClose={onClose} busy={busy}>
      {sent ? (
        <div className="space-y-4 py-4 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white/[0.05] text-emerald-400"><CheckCircle2 size={26} strokeWidth={1.75} /></span>
          <p className="text-sm leading-relaxed text-cp-ink">Thanks for telling us. Our team reviews every report. The person you reported is not told who reported them.</p>
          <p className="text-xs text-cp-sub">If you feel unsafe right now, call 112 (India emergency) first.</p>
          <button type="button" onClick={onClose} className={`${ui.primary} h-11 w-full text-sm`}>Done</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 pt-1">
          <fieldset>
            <legend className={ui.label}>What is wrong?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {reasons.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={reason === option}
                  onClick={() => setReason(option)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition duration-150 active:scale-95 ${reason === option ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'}`}
                >
                  {option}
                </button>
              ))}
            </div>
          </fieldset>
          <label className={ui.label}>Details (optional)
            <textarea rows={4} maxLength={1000} value={details} onChange={(event) => setDetails(event.target.value)} placeholder="What happened? Add dates, messages or anything that helps us review it." className={`${ui.textarea} mt-1`} />
          </label>
          {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
          <button type="submit" disabled={busy} className={`${ui.danger} h-11 w-full text-sm`}><Flag size={15} />{busy ? 'Sending…' : 'Send report'}</button>
          <p className="text-[11px] leading-relaxed text-cp-faint">{content ? 'You can also mute or block the person who shared it from their profile.' : 'You can also block this person from their profile.'} In an emergency, call 112.</p>
        </form>
      )}
    </Sheet>
  );
}
