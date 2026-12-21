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

// Report a traveller (reportedUserId) or a trip (tripId). Reports are private to the
// reporter and the Caspian Pal team, and show up in Settings → Safety & Trust → Report history.
export default function ReportSheet({ supabase, currentUser, reportedUserId = '', tripId = '', subject = '', onClose }) {
  const [reason, setReason] = useState(tripId && !reportedUserId ? 'Misleading trip' : 'Fake profile');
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
      reported_user_id: reportedUserId || null,
      trip_id: tripId || null,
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
    <Sheet title={sent ? 'Report sent' : `Report ${subject || (tripId && !reportedUserId ? 'trip' : 'traveller')}`} onClose={onClose} busy={busy}>
      {sent ? (
        <div className="space-y-4 py-4 text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#2563EB]/25 bg-[#2563EB]/10 text-[#3B82F6] shadow-[0_0_40px_-8px_rgba(37,99,235,0.45)]"><CheckCircle2 size={28} strokeWidth={1.9} /></span>
          <p className="text-sm leading-relaxed text-[#F3F4F6]">Thanks for telling us. Our team reviews every report. The person you reported is not told who reported them.</p>
          <p className="text-xs text-[#9CA3AF]">If you feel unsafe right now, call 112 (India emergency) first.</p>
          <button type="button" onClick={onClose} className={`${ui.primary} h-11 w-full text-sm`}>Done</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4 pt-1">
          <fieldset>
            <legend className={ui.label}>What is wrong?</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {REPORT_REASONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={reason === option}
                  onClick={() => setReason(option)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition duration-150 active:scale-95 ${reason === option ? 'border-[#2563EB] bg-[#2563EB] text-white shadow-[0_2px_12px_rgba(37,99,235,0.3)]' : 'border-white/[0.07] bg-[#171717] text-[#F3F4F6] hover:border-white/[0.16]'}`}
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
          <p className="text-[11px] leading-relaxed text-[#8A8A8A]">You can also block this person from their profile. In an emergency, call 112.</p>
        </form>
      )}
    </Sheet>
  );
}
