// Admin: co-traveller documents waiting for a decision (20261231270000). The photo opens through a
// short signed link and is deleted once decided.
import React, { useCallback, useEffect, useState } from 'react';
import { ageOn } from '../idVerification';
import { ui } from '../travelTheme';

const BUCKET = 'verification-docs';
const DOC_WORDS = { government_id: 'Government ID', birth_certificate: 'Birth certificate', school_id: 'School ID' };

export default function CoTravellerReview({ supabase, onOpenPhoto }) {
  const [rows, setRows] = useState([]);
  const [urls, setUrls] = useState({});
  const [reasons, setReasons] = useState({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: listError } = await supabase.rpc('caspian_admin_list_co_travellers');
    if (listError) { console.error('Co-traveller list error:', listError.message); return; }
    const list = data || [];
    setRows(list);
    const paths = list.map((row) => row.doc_path).filter(Boolean);
    if (!paths.length) return;
    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 300);
    setUrls(Object.fromEntries((signed || []).map((item) => [item.path, item.signedUrl])));
  }, [supabase]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  const decide = async (row, approve) => {
    const reason = (reasons[row.id] || '').trim();
    if (!approve && !reason) { setError('Write why it is rejected, then reject.'); return; }
    setBusy(row.id);
    setError('');
    const { data: path, error: reviewError } = await supabase.rpc('caspian_admin_review_co_traveller', { p_id: row.id, p_approve: approve, p_reason: reason });
    if (reviewError) setError('Could not save the decision.');
    else {
      if (path) await supabase.storage.from(BUCKET).remove([path]);
      setRows((current) => current.filter((item) => item.id !== row.id));
    }
    setBusy('');
  };

  if (!rows.length) return null;
  return (
    <section aria-label="Co-traveller documents" className="space-y-2" data-co-review="">
      <h2 className="text-[13px] font-bold text-cp-ink">Co-traveller documents · {rows.length}</h2>
      {error && <p role="alert" className="text-xs text-cp-danger">{error}</p>}
      {rows.map((row) => (
        <div key={row.id} className={`${ui.card} space-y-2 p-3 text-[12.5px]`}>
          <p className="font-semibold text-cp-ink">{row.name} · {ageOn(row.dob)} years · {row.relation}</p>
          <p className="text-cp-sub">{DOC_WORDS[row.doc_type]} · {row.trip_title} · host {row.host_username || 'unknown'}</p>
          {urls[row.doc_path] && (
            <button type="button" onClick={() => onOpenPhoto(urls[row.doc_path], `${row.name}'s document`)} className="block w-full overflow-hidden rounded-xl border border-cp-line">
              <img src={urls[row.doc_path]} alt={`${row.name}'s document`} decoding="async" className="max-h-40 w-full object-contain" />
            </button>
          )}
          <input value={reasons[row.id] || ''} maxLength={300} onChange={(event) => setReasons({ ...reasons, [row.id]: event.target.value })} placeholder="Reason, if rejecting" aria-label={`Reason for rejecting ${row.name}`} className={ui.input} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy === row.id} onClick={() => void decide(row, false)} className={`${ui.secondary} h-11`}>Reject</button>
            <button type="button" disabled={busy === row.id} onClick={() => void decide(row, true)} className={`${ui.primary} h-11`}>Approve</button>
          </div>
        </div>
      ))}
    </section>
  );
}
