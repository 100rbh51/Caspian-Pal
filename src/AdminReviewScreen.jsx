// ID review for Caspian Pal admins (profiles.is_admin). Requests come from admin_list_verifications;
// the photos are in the private verification-docs bucket and open through signed links that last
// 5 minutes. Approve, reject (with a reason the member sees) or revoke an approved ID. Every
// decision is recorded in the audit log and the member is notified.
// Nothing is approved without an admin (20261231247000); the checks shown with a request ran on the
// member's phone and only help the review.
import React, { useCallback, useEffect, useState } from 'react';
import { Ban, BadgeCheck, ChevronLeft, CircleAlert, IdCard, ImageOff, RefreshCw, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { idTypeLabel, ageOn } from './idVerification';
import { ListRowSkeleton, SkeletonGroup, TravellerAvatar } from './travelUi';
import { ui } from './travelTheme';
import { useBackLayer } from './backStack';
import { OFFLINE_MESSAGE, isNetworkError } from './userMessages';

import CoTravellerReview from './trips/CoTravellerReview';
const BUCKET = 'verification-docs';
const LINK_SECONDS = 300;
const TABS = [['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['revoked', 'Revoked']];
const CHECK_LABELS = [['face_verified', 'Face'], ['ocr_doc_matched', 'ID text'], ['id_number_matched', 'Number'], ['name_matched', 'Name'], ['profile_name_matched', 'Profile name']];

// The automatic check results sent with a request, one word each.
function CheckResults({ row }) {
  const checks = row.auto_checks;
  if (!checks || typeof checks !== 'object') return null;
  return (
    <div data-review-checks={row.review_mode || 'manual'} className="text-[11px]">
      <p className="font-semibold text-cp-ink-3">
        {checks.manual_fallback ? 'Sent to a person by the member' : 'Photo checks on their phone'}
      </p>
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
        {CHECK_LABELS.map(([key, label]) => (
          <li key={key} className={checks[key] ? 'text-cp-good' : 'text-cp-faint'}>{checks[key] ? '✓' : '✕'} {label}</li>
        ))}
        {Number.isFinite(Number(checks.ocr_confidence)) && <li className="text-cp-faint">Text read {Math.round(Number(checks.ocr_confidence))}%</li>}
      </ul>
    </div>
  );
}
const REJECT_REASONS = [
  'The photos are blurry or cut off.',
  'The selfie does not match the photo on the ID.',
  'The name or date of birth does not match the ID.',
  'The ID looks edited, or is a photocopy or screenshot.',
  'This document isn’t one of the accepted government IDs.'
];
const REVOKE_REASONS = [
  'The ID was found to belong to someone else.',
  'Reports from other travellers showed the profile is not genuine.',
  'The ID has expired or is no longer valid.'
];

const when = (value) => {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? new Date(time).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
};
const dayOf = (value) => {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};
const failText = (error, fallback) => {
  if (isNetworkError(error)) return OFFLINE_MESSAGE;
  const text = String(error?.message || '');
  return text && text.length < 200 && !/violates|syntax|relation|column|jwt/i.test(text) ? text : fallback;
};

function DocPhoto({ label, url, onOpen }) {
  return (
    <figure className="min-w-0">
      {url ? (
        <button type="button" onClick={() => onOpen(url, label)} aria-label={`Open ${label}`} className="block w-full overflow-hidden rounded-lg border border-white/[0.08] bg-black/80">
          <img decoding="async" src={url} alt={label} className="aspect-[3/4] w-full object-cover" />
        </button>
      ) : (
        <span className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-white/[0.12] text-[10px] text-cp-faint">
          <ImageOff size={16} />None
        </span>
      )}
      <figcaption className="mt-1 truncate text-center text-[10px] font-semibold text-cp-sub">{label}</figcaption>
    </figure>
  );
}

function ReasonPicker({ reasons, value, onChange }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {reasons.map((reason) => (
          <button
            key={reason}
            type="button"
            aria-pressed={value === reason}
            onClick={() => onChange(reason)}
            className={`rounded-full border px-2.5 py-1 text-left text-[11px] font-medium transition active:scale-95 ${value === reason ? 'border-[#2563EB] bg-[#2563EB]/15 text-cp-link-soft' : 'border-white/[0.08] bg-cp-input text-cp-ink-3'} cp-hit`}
          >
            {reason}
          </button>
        ))}
      </div>
      <textarea rows={2} maxLength={300} value={value} onChange={(event) => onChange(event.target.value)} placeholder="Reason the member will see" className={ui.textarea} />
    </div>
  );
}

function RequestCard({ row, urls, busy, onDecide, onOpenPhoto, onOpenProfile }) {
  const [mode, setMode] = useState('');
  const [reason, setReason] = useState('');
  const hasId = Boolean(row.id_type);
  const age = row.dob_on_id ? ageOn(row.dob_on_id) : NaN;
  const decide = (decision) => {
    if (!['approve', 'confirm'].includes(decision) && reason.trim().length < 3) return;
    onDecide(row, decision, reason.trim());
  };
  const unaudited = row.status === 'approved' && row.review_mode === 'auto' && !row.audited_at;
  return (
    <article data-review-request={row.id} className={`${ui.card} space-y-3 p-3.5`}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => onOpenProfile?.(row.user_id)} aria-label={`Open ${row.username || 'member'}'s profile`}>
          <TravellerAvatar profile={{ avatar_url: row.avatar_url, username: row.username }} size="h-11 w-11" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 truncate text-sm font-bold text-cp-ink">
            {row.username || 'member'}{row.is_verified && <BadgeCheck size={14} className="shrink-0 text-cp-link" />}
          </p>
          <p className="truncate text-[11px] text-cp-sub">{row.full_name || 'No name on profile'} · joined {dayOf(row.joined_at)}</p>
          <p className="text-[11px] text-cp-faint">Sent {when(row.created_at)} · {row.attempts} request{row.attempts === 1 ? '' : 's'} in all</p>
        </div>
      </div>

      {row.same_id_elsewhere > 0 && (
        <p className="flex items-start gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] font-semibold text-cp-danger">
          <ShieldAlert size={14} className="mt-px shrink-0" />This ID number was also sent by {row.same_id_elsewhere} other account{row.same_id_elsewhere === 1 ? '' : 's'}.
        </p>
      )}

      {hasId ? (
        <>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
            <div><dt className="text-[10px] uppercase tracking-wider text-cp-faint">ID</dt><dd className="font-semibold text-cp-ink">{idTypeLabel(row.id_type)} ···{row.id_last4}</dd></div>
            {row.source === 'digilocker_document' && (
              <div data-review-source=""><dt className="text-[10px] uppercase tracking-wider text-cp-faint">From</dt><dd className="font-semibold text-cp-ink">Shared document{row.document_ref ? ` · ${row.document_ref}` : ''}</dd></div>
            )}
            <div><dt className="text-[10px] uppercase tracking-wider text-cp-faint">Date of birth</dt><dd className="font-semibold tabular-nums text-cp-ink">{dayOf(row.dob_on_id)}{Number.isFinite(age) ? ` · ${age}` : ''}</dd></div>
            <div className="col-span-2"><dt className="text-[10px] uppercase tracking-wider text-cp-faint">Name on ID</dt><dd className="font-semibold text-cp-ink">{row.full_name_on_id}</dd></div>
          </dl>
          <div className="grid grid-cols-3 gap-2">
            <DocPhoto label={row.source === 'digilocker_document' ? 'Document' : 'Front'} url={urls[row.front_path]} onOpen={onOpenPhoto} />
            <DocPhoto label="Back" url={row.back_path ? urls[row.back_path] : ''} onOpen={onOpenPhoto} />
            <DocPhoto label="Selfie" url={urls[row.selfie_path]} onOpen={onOpenPhoto} />
          </div>
          <CheckResults row={row} />
          <p className="text-[10px] text-cp-faint">Consent given {when(row.consent_accepted_at)}. Photo links expire after 5 minutes.</p>
        </>
      ) : (
        <p className="flex items-start gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5 text-[11px] text-cp-sub">
          <IdCard size={14} className="mt-px shrink-0" />An older request without a government ID{row.note ? `: “${row.note}”` : '.'} Reject it so the member is asked for their ID.
        </p>
      )}

      {row.rejection_reason && row.status !== 'pending' && (
        <p className="text-[11px] text-cp-sub"><span className="font-semibold text-cp-ink-3">Reason:</span> {row.rejection_reason}</p>
      )}
      {row.reviewed_at && (
        <p className="text-[10px] text-cp-faint">
          {row.status[0].toUpperCase()}{row.status.slice(1)} by {row.reviewer_username || (row.review_mode === 'auto' ? 'the automatic checks' : 'an admin')} on {when(row.reviewed_at)}
          {row.audited_at ? ` · looked at ${when(row.audited_at)}` : ''}
        </p>
      )}
      {row.history?.length > 1 && (
        <details className="text-[11px] text-cp-sub">
          <summary className="cursor-pointer font-semibold text-cp-ink-3">History ({row.history.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {row.history.map((item, index) => <li key={`${item.at}-${index}`}>{when(item.at)} · {item.action}{item.reason ? `: ${item.reason}` : ''}</li>)}
          </ul>
        </details>
      )}

      {row.status === 'pending' && !mode && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} onClick={() => { setMode('reject'); setReason(hasId ? '' : REJECT_REASONS[4]); }} className={`${ui.danger} h-10 text-xs cp-hit`}><Ban size={14} />Reject</button>
          <button type="button" disabled={busy || !hasId} onClick={() => decide('approve')} className={`${ui.primary} h-10 text-xs cp-hit`} data-review-approve>
            <ShieldCheck size={14} />{busy ? 'Saving…' : 'Approve'}
          </button>
        </div>
      )}
      {row.status === 'approved' && !mode && unaudited && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} onClick={() => { setMode('revoke'); setReason(''); }} className={`${ui.danger} h-10 text-xs cp-hit`}><ShieldAlert size={14} />Revoke</button>
          <button type="button" disabled={busy} onClick={() => decide('confirm')} className={`${ui.primary} h-10 text-xs cp-hit`} data-review-confirm>
            <ShieldCheck size={14} />{busy ? 'Saving…' : 'Looks right'}
          </button>
        </div>
      )}
      {row.status === 'approved' && !mode && !unaudited && (
        <button type="button" disabled={busy} onClick={() => { setMode('revoke'); setReason(''); }} className={`${ui.danger} h-10 w-full text-xs`}><ShieldAlert size={14} />Revoke verification</button>
      )}
      {mode && (
        <div className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-2.5">
          <p className="text-xs font-semibold text-cp-ink">{mode === 'reject' ? 'Why is it not approved?' : 'Why is the badge being removed?'}</p>
          <ReasonPicker reasons={mode === 'reject' ? REJECT_REASONS : REVOKE_REASONS} value={reason} onChange={setReason} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => setMode('')} className={`${ui.secondary} h-9 text-xs cp-hit`}>Cancel</button>
            <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => decide(mode)} className={`${ui.danger} h-9 text-xs cp-hit`}>
              {busy ? 'Saving…' : mode === 'reject' ? 'Reject' : 'Revoke'}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export default function AdminReviewScreen({ supabase, onClose, onOpenProfile }) {
  const [tab, setTab] = useState('pending');
  const [rows, setRows] = useState([]);
  const [urls, setUrls] = useState({});
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [photo, setPhoto] = useState(null);
  useBackLayer(true, () => (photo ? setPhoto(null) : onClose()));

  const load = useCallback(async (status) => {
    setState('loading');
    setError('');
    const { data, error: listError } = await supabase.rpc('admin_list_verifications', { p_status: status, p_limit: 50 });
    if (listError) {
      console.error('ID review load error:', listError.message);
      setRows([]);
      setState('error');
      setError(listError.code === '42501' ? 'Only Caspian Pal admins can review IDs.' : failText(listError, 'Could not load ID checks.'));
      return;
    }
    const list = Array.isArray(data) ? data : [];
    setRows(list);
    setState('ready');
    const paths = [...new Set(list.flatMap((row) => [row.front_path, row.back_path, row.selfie_path]).filter(Boolean))];
    if (!paths.length) return;
    const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS);
    if (signError) {
      console.error('ID photo links error:', signError.message);
      setError('The photos could not be opened. Pull to refresh in a moment.');
      return;
    }
    setUrls(Object.fromEntries((signed || []).filter((item) => item.signedUrl).map((item) => [item.path, item.signedUrl])));
  }, [supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(tab); }, 0);
    return () => window.clearTimeout(timer);
  }, [load, tab]);

  const decide = async (row, decision, reason) => {
    if (busyId) return;
    setBusyId(row.id);
    setNotice('');
    setError('');
    const { error: reviewError } = await supabase.rpc('admin_review_verification', { p_request_id: row.id, p_decision: decision, p_reason: reason });
    setBusyId('');
    if (reviewError) {
      setError(failText(reviewError, 'Could not save the decision.'));
      return;
    }
    if (decision === 'confirm' && tab !== 'auto') {
      setRows((current) => current.map((item) => (item.id === row.id ? { ...item, audited_at: new Date().toISOString() } : item)));
    } else {
      setRows((current) => current.filter((item) => item.id !== row.id));
    }
    setNotice(decision === 'approve' ? `${row.username || 'The member'} is verified.`
      : decision === 'confirm' ? `Marked ${row.username || 'the member'}’s automatic approval as looked at.`
        : decision === 'reject' ? `${row.username || 'The member'} was asked to try again.` : `${row.username || 'The member'} is no longer verified.`);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="ID review" data-admin-review="" className="fixed inset-0 z-[94] mx-auto flex w-full max-w-[min(100vw,430px)] flex-col bg-cp-bg text-cp-ink">
      <header className="safe-top shrink-0 border-b border-white/[0.08] bg-cp-card px-3 pb-2 pt-2">
        <div className="flex items-center gap-2">
          <button type="button" aria-label="Close ID review" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full text-cp-sub hover:bg-white/[0.06] cp-hit"><ChevronLeft size={20} /></button>
          <div className="min-w-0 flex-1">
            <h1 className="m-0 truncate text-[17px] font-bold">ID review</h1>
            <p className="truncate text-[11px] text-cp-sub">Approve real people. Reject anything you are unsure about.</p>
          </div>
          <button type="button" aria-label="Refresh" onClick={() => void load(tab)} className="flex h-9 w-9 items-center justify-center rounded-full text-cp-sub hover:bg-white/[0.06] cp-hit"><RefreshCw size={17} /></button>
        </div>
        <div role="tablist" aria-label="Requests" className="mt-2 grid grid-cols-5 gap-1 rounded-2xl border border-white/[0.06] bg-white/[0.03] p-1">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`min-w-0 rounded-xl py-1.5 text-[11px] font-semibold transition ${tab === key ? 'bg-[#2563EB] text-white' : 'text-cp-sub'} cp-hit`}>
              <span className="block truncate">{label}{key === tab && state === 'ready' ? ` · ${rows.length}` : ''}</span>
            </button>
          ))}
        </div>
      </header>

      <div className="native-scrollbar-hidden min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3" style={{ paddingBottom: 'max(1rem, var(--cp-safe-bottom))' }}>
        {tab === 'pending' && <CoTravellerReview supabase={supabase} onOpenPhoto={(url, label) => setPhoto({ url, label })} />}
        {notice && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs font-semibold text-cp-good">{notice}</p>}
        {error && <p role="alert" className="flex items-start gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-cp-danger"><CircleAlert size={14} className="mt-px shrink-0" />{error}</p>}
        {state === 'loading' && <SkeletonGroup label="Loading ID checks" className="py-2"><ListRowSkeleton rows={3} /></SkeletonGroup>}
        {state === 'ready' && rows.length === 0 && (
          <p className="rounded-2xl border border-dashed border-white/[0.08] px-4 py-8 text-center text-sm text-cp-sub">
            {tab === 'pending' ? 'No ID checks waiting. New requests show up here.' : tab === 'auto' ? 'No automatic approvals to look at.' : `No ${tab} requests.`}
          </p>
        )}
        {rows.map((row) => (
          <RequestCard
            key={row.id}
            row={row}
            urls={urls}
            busy={busyId === row.id}
            onDecide={(item, decision, reason) => void decide(item, decision, reason)}
            onOpenPhoto={(url, label) => setPhoto({ url, label })}
            onOpenProfile={onOpenProfile}
          />
        ))}
      </div>

      {photo && (
        <div role="dialog" aria-modal="true" aria-label={photo.label} className="fixed inset-0 z-[97] mx-auto flex w-full max-w-[min(100vw,430px)] flex-col bg-black/95" onClick={() => setPhoto(null)}>
          <div className="safe-top flex shrink-0 items-center justify-between px-3 py-2 text-white">
            <p className="text-sm font-semibold">{photo.label}</p>
            <button type="button" aria-label="Close photo" onClick={() => setPhoto(null)} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 cp-hit"><X size={18} /></button>
          </div>
          <img decoding="async" src={photo.url} alt={photo.label} className="min-h-0 flex-1 object-contain" />
        </div>
      )}
    </div>
  );
}
