// What a host sees about someone asking to join, before answering: only counted facts
// (caspian_applicant_trust, 20261231249000). No scores or percentages made up from them.
import React, { useEffect, useState } from 'react';
import { BadgeCheck, CircleHelp, Flag, Star, Users } from 'lucide-react';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const Fact = ({ icon: Icon, label, value, good = false, id }) => (
  <div className="flex items-start gap-2.5 py-1.5" data-trust-fact={id}>
    <Icon size={15} strokeWidth={1.9} aria-hidden className={`mt-0.5 shrink-0 ${good ? 'text-cp-good' : 'text-cp-sub'}`} />
    <dt className="m-0 shrink-0 text-[12px] text-cp-sub">{label}</dt>
    <dd className="m-0 min-w-0 flex-1 text-right text-[12px] font-semibold leading-snug text-cp-ink">{value}</dd>
  </div>
);

export default function ApplicantTrustCard({ supabase, requestId }) {
  const [state, setState] = useState({ status: 'loading', facts: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void supabase.rpc('caspian_applicant_trust', { p_request_id: requestId }).then(({ data, error }) => {
      if (!active) return;
      const facts = Array.isArray(data) ? data[0] : data;
      if (error) console.warn('Applicant facts could not load:', error.message);
      setState({ status: error || !facts ? 'error' : 'ready', facts: facts || null });
    });
    return () => { active = false; };
  }, [supabase, requestId, attempt]);

  const { status, facts } = state;
  const names = facts?.mutual_names || [];
  const more = (facts?.mutual_count || 0) - names.length;

  return (
    <section aria-label="Applicant trust card" data-trust-card={status} className="mt-3 rounded-2xl border border-white/[0.08] bg-cp-card px-3.5 py-2">
      {status === 'loading' && <span role="status" aria-label="Loading applicant facts" className="cp-skeleton my-1.5 block h-[104px] rounded-xl" />}
      {status === 'error' && (
        <p className="m-0 py-1.5 text-[12px] text-cp-faint">
          Their details could not load. <button type="button" onClick={() => { setState({ status: 'loading', facts: null }); setAttempt((n) => n + 1); }} className="font-semibold text-cp-link">Try again</button>
        </p>
      )}
      {status === 'ready' && (
        <dl className="m-0">
          <Fact id="id" icon={facts.id_verified ? BadgeCheck : CircleHelp} good={facts.id_verified} label="Government ID" value={facts.id_verified ? 'Verified' : 'Not verified'} />
          <Fact id="trips" icon={Flag} label="Completed trips" value={facts.completed_trips || 'None yet'} />
          <Fact id="reviews" icon={Star} label="Companion ratings" value={facts.ratings_count > 0 ? `${Number(facts.average_rating).toFixed(1)} of 5 from ${plural(facts.ratings_count, 'rating')}` : 'No ratings yet'} />
          <Fact
            id="mutual"
            icon={Users}
            label="Mutual companions"
            value={facts.mutual_count > 0 ? `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}` : 'None'}
          />
        </dl>
      )}
    </section>
  );
}
