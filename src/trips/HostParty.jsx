// "Your details and co-travellers" in Host a trip, and what a trip's page says about them.
import React, { useEffect, useState } from 'react';
import { Phone, Plus, Users, X } from 'lucide-react';
import { ui } from '../travelTheme';
import { MAX_CO_TRAVELLERS, PARTY_GENDERS, RELATIONS } from './partyDetails';

const problem = (text) => text && <span className="mt-1 block text-[11px] font-normal text-cp-danger">{text}</span>;

export function HostPartyFields({ form, errors, update }) {
  const people = form.co_travellers || [];
  const change = (index, key, value) => update('co_travellers', people.map((person, at) => (at === index ? { ...person, [key]: value } : person)));
  return (
    <div className="space-y-3" data-host-party="">
      <label className={ui.label}>
        Your full name
        <input value={form.host_name || ''} maxLength={80} autoComplete="name" onChange={(event) => update('host_name', event.target.value)} className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.host_name)} data-host-name="" />
        {problem(errors.host_name)}
      </label>
      <label className={ui.label}>
        Contact number (optional)
        <input value={form.host_phone || ''} maxLength={18} type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" onChange={(event) => update('host_phone', event.target.value.replace(/[^0-9+ ]/g, ''))} className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.host_phone)} data-host-phone="" />
        <span className="mt-1 block text-[11px] font-normal text-cp-sub">Shown only to people whose request you accept.</span>
        {problem(errors.host_phone)}
      </label>
      {people.map((person, index) => (
        <fieldset key={index} className="min-w-0 rounded-xl border border-white/[0.08] p-3" data-co-traveller="">
          <div className="flex items-center justify-between gap-2">
            <legend className="float-left text-[13px] font-semibold text-cp-ink">Co-traveller {index + 1}</legend>
            <button type="button" aria-label={`Remove co-traveller ${index + 1}`} onClick={() => update('co_travellers', people.filter((_, at) => at !== index))} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub cp-hit"><X size={15} /></button>
          </div>
          <input value={person.name} maxLength={80} onChange={(event) => change(index, 'name', event.target.value)} placeholder="Full name" aria-label={`Co-traveller ${index + 1} name`} className={`${ui.input} mt-2`} data-co-name="" />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <select value={person.relation} onChange={(event) => change(index, 'relation', event.target.value)} aria-label={`Co-traveller ${index + 1} relation`} className={ui.input} data-co-relation="">
              <option value="">Relation</option>
              {RELATIONS.map((relation) => <option key={relation} value={relation}>{relation}</option>)}
            </select>
            <select value={person.gender} onChange={(event) => change(index, 'gender', event.target.value)} aria-label={`Co-traveller ${index + 1} gender`} className={ui.input} data-co-gender="">
              <option value="">Gender</option>
              {PARTY_GENDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </fieldset>
      ))}
      {problem(errors.co_travellers)}
      {people.length < MAX_CO_TRAVELLERS && (
        <button type="button" data-co-add="" onClick={() => update('co_travellers', [...people, { name: '', relation: '', gender: '' }])} className="flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-cp-link">
          <Plus size={15} aria-hidden />{people.length ? 'Add another person' : 'Travelling with someone? Add co-traveller'}
        </button>
      )}
      {people.length > 0 && <p className="text-[11px] leading-relaxed text-cp-sub">{people.length + 1} seats are yours, on top of the open seats. Co-travellers are not ID-verified, and travellers see that.</p>}
    </div>
  );
}

const GENDER_WORDS = { Female: 'woman', Male: 'man', Other: 'other' };

export function TripPartyNote({ supabase, trip }) {
  const [party, setParty] = useState(null);
  useEffect(() => {
    let live = true;
    void supabase.rpc('caspian_trip_party', { p_trip_id: trip.id }).then(({ data }) => { if (live) setParty({ id: trip.id, ...(data || {}) }); });
    return () => { live = false; };
  }, [supabase, trip.id, trip.party_size]);
  if (!party || party.id !== trip.id) return null;
  const genders = party.genders || [];
  if (!genders.length && !party.phone) return null;
  return (
    <section aria-label="Travelling with the host" data-trip-party="" className={`${ui.card} space-y-1.5 p-3.5 text-[13px]`}>
      {genders.length > 0 && (
        <>
          <p className="flex items-center gap-2 font-semibold text-cp-ink"><Users size={15} aria-hidden className="text-cp-link" />{genders.length} more travelling with the host ({genders.map((gender) => GENDER_WORDS[gender] || 'other').join(', ')})</p>
          <p className="text-[12px] text-cp-sub">Not ID-verified on Caspian Pal.</p>
        </>
      )}
      {(party.co_travellers || []).map((person) => <p key={person.name} className="text-cp-ink">{person.name} · {person.relation}</p>)}
      {party.phone && (
        <a href={`tel:${party.phone}`} className="flex min-h-11 items-center gap-2 font-semibold text-cp-link"><Phone size={15} aria-hidden />{party.host_name}: {party.phone}</a>
      )}
    </section>
  );
}
