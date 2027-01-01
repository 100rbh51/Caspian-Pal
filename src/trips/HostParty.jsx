// Step 1 of Host a trip ("Who is travelling"), and what a trip's page says about co-travellers.
import React, { useEffect, useState } from 'react';
import { BadgeCheck, Camera, Check, Phone, Plus, Users, X } from 'lucide-react';
import CaspianDatePicker from '../components/CaspianDatePicker';
import { ageOn, latestAdultDob, prepareIdPhoto } from '../idVerification';
import MaskEditor from '../kyc/MaskEditor';
import { coverBoxes } from '../kyc/kycEngine';
import { ui } from '../travelTheme';
import { todayIST } from '../tripUtils';
import { ADULT_RELATIONS, CHILD_DOCS, CHILD_RELATIONS, MAX_CO_TRAVELLERS, PARTY_GENDERS, keepsDocument, newCoTraveller } from './partyDetails';

const problem = (text) => text && <span data-invalid="true" className="mt-1 block text-[11px] font-normal text-cp-danger">{text}</span>;
const yearsBefore = (iso, years) => `${Number(iso.slice(0, 4)) - years}${iso.slice(4) === '-02-29' ? '-02-28' : iso.slice(4)}`;
const STATUS = { pending: 'Waiting for review', approved: 'Approved', parent_linked: 'Linked to your verified account' };

function DocumentField({ person, doc, onDoc }) {
  const [editing, setEditing] = useState(null);
  const [note, setNote] = useState('');
  const government = person.doc_type === 'government_id';
  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setNote('');
    try { setEditing((await prepareIdPhoto(file)).blob); } catch (error) { setNote(error.message); }
  };
  const done = async (boxes) => {
    if (government && !boxes.length) { setEditing(null); setNote('Black out the ID number first, then tap Done.'); return; }
    try { onDoc(await coverBoxes(editing, boxes)); } catch (error) { setNote(error.message); }
    setEditing(null);
  };
  const kept = !doc && keepsDocument(person);
  return (
    <div className="mt-2">
      {person.status === 'rejected' && <p className="mb-1 text-[11px] text-cp-danger">Not approved: {person.reason}. Add a new photo.</p>}
      <label className="relative flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-cp-line px-3 text-[13px] font-semibold text-cp-ink" data-co-doc="">
        {doc || kept ? <Check size={15} aria-hidden className="text-cp-good" /> : <Camera size={15} aria-hidden className="text-cp-link" />}
        <span className="min-w-0 flex-1">{doc ? 'Photo ready. Tap to replace' : kept ? (STATUS[person.status] || 'Sent') : government ? 'Upload their government ID' : 'Upload the document'}</span>
        <input type="file" accept="image/*" onChange={pick} className="sr-only" aria-label={`Document for ${person.name || 'this co-traveller'}`} />
      </label>
      {note && <p role="alert" className="mt-1 text-[11px] text-cp-danger">{note}</p>}
      {editing && <MaskEditor blob={editing} onCancel={() => setEditing(null)} onDone={(boxes) => void done(boxes)} />}
    </div>
  );
}

export function HostPartyFields({ form, errors, update, docs, onDoc, verified }) {
  const people = form.co_travellers || [];
  const change = (id, patch) => update('co_travellers', people.map((person) => (person.id === id ? { ...person, ...patch } : person)));
  const today = todayIST();
  const full = people.length >= MAX_CO_TRAVELLERS;
  const addButton = 'flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-cp-line px-2 text-[13px] font-semibold text-cp-link transition active:scale-[0.98]';
  return (
    <div className="space-y-3" data-host-party="">
      <h3 className="text-[15px] font-bold text-cp-ink">You, the lead traveller</h3>
      <label className={ui.label}>
        Full name
        <input value={form.host_name || ''} maxLength={80} autoComplete="name" onChange={(event) => update('host_name', event.target.value)} className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.host_name)} data-host-name="" />
        {problem(errors.host_name)}
      </label>
      <div className="grid grid-cols-2 items-start gap-3">
        <div className={ui.label}>
          Date of birth
          <CaspianDatePicker value={form.host_dob || ''} max={latestAdultDob()} onChange={(value) => update('host_dob', value)} label="Your date of birth" startInYears className={`${ui.input} mt-1 w-full`} data-host-dob="" />
          {problem(errors.host_dob)}
        </div>
        <label className={ui.label}>
          Home city
          <input value={form.home_city || ''} maxLength={80} onChange={(event) => update('home_city', event.target.value)} placeholder="e.g. Prayagraj" className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.home_city)} data-home-city="" />
          {problem(errors.home_city)}
        </label>
      </div>
      <label className={ui.label}>
        Contact number (optional)
        <input value={form.host_phone || ''} maxLength={18} type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" onChange={(event) => update('host_phone', event.target.value.replace(/[^0-9+ ]/g, ''))} className={`${ui.input} mt-1`} aria-invalid={Boolean(errors.host_phone)} data-host-phone="" />
        <span className="mt-1 block text-[11px] font-normal text-cp-sub">Shown only to people whose request you accept.</span>
        {problem(errors.host_phone)}
      </label>
      <p className="flex items-start gap-2 text-[12px] text-cp-sub" data-lead-id="">
        <BadgeCheck size={15} aria-hidden className={`mt-px shrink-0 ${verified ? 'text-cp-good' : 'text-cp-faint'}`} />
        {verified ? 'Your government ID is verified.' : 'Your ID is not verified yet. You can plan now and verify when you publish.'}
      </p>

      <div className="border-t border-white/[0.07] pt-3">
        <h3 className="text-[15px] font-bold text-cp-ink">Anyone coming with you?</h3>
        <p className="mt-0.5 text-[12px] text-cp-sub">Friends, a partner or your children. Each one gets a seat.</p>
      </div>
      {people.map((person, index) => {
        const child = person.kind === 'child';
        const years = ageOn(person.dob);
        return (
          <div key={person.id} className="rounded-xl border border-white/[0.08] p-3" data-co-traveller={person.kind}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-cp-ink">{child ? 'Child' : 'Adult'} {index + 1}{Number.isFinite(years) ? ` · ${years} years` : ''}</p>
              <button type="button" aria-label={`Remove co-traveller ${index + 1}`} onClick={() => update('co_travellers', people.filter((item) => item.id !== person.id))} className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub cp-hit"><X size={15} /></button>
            </div>
            <input value={person.name} maxLength={80} onChange={(event) => change(person.id, { name: event.target.value })} placeholder="Full name" aria-label={`Co-traveller ${index + 1} name`} className={`${ui.input} mt-2`} data-co-name="" />
            <CaspianDatePicker
              value={person.dob}
              min={child ? yearsBefore(today, 18) : undefined}
              max={child ? yearsBefore(today, 1) : latestAdultDob()}
              onChange={(value) => change(person.id, { dob: value })}
              label={`Co-traveller ${index + 1} date of birth`}
              placeholder="Date of birth"
              startInYears
              className={`${ui.input} mt-2 w-full`}
              data-co-dob=""
            />
            <div className="mt-2 grid grid-cols-2 gap-2">
              <select value={person.relation} onChange={(event) => change(person.id, { relation: event.target.value })} aria-label={`Co-traveller ${index + 1} relation`} className={ui.input} data-co-relation="">
                <option value="">Relation</option>
                {(child ? CHILD_RELATIONS : ADULT_RELATIONS).map((relation) => <option key={relation} value={relation}>{relation}</option>)}
              </select>
              <select value={person.gender} onChange={(event) => change(person.id, { gender: event.target.value })} aria-label={`Co-traveller ${index + 1} gender`} className={ui.input} data-co-gender="">
                <option value="">Gender</option>
                {PARTY_GENDERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            {child && (
              <select value={person.doc_type} onChange={(event) => change(person.id, { doc_type: event.target.value })} aria-label={`Co-traveller ${index + 1} proof`} className={`${ui.input} mt-2`} data-co-proof="">
                <option value="">How to confirm this child</option>
                {CHILD_DOCS.map(([value, label]) => <option key={value} value={value} disabled={value === 'parent' && !verified}>{label}</option>)}
              </select>
            )}
            {person.doc_type && person.doc_type !== 'parent' && <DocumentField person={person} doc={docs[person.id]} onDoc={(blob) => onDoc(person.id, blob)} />}
            {problem(errors[`co_${person.id}`])}
          </div>
        );
      })}
      {problem(errors.co_travellers)}
      {!full && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" data-co-add="adult" onClick={() => update('co_travellers', [...people, newCoTraveller('adult')])} className={addButton}><Plus size={15} aria-hidden />Friend or partner</button>
          <button type="button" data-co-add="child" onClick={() => update('co_travellers', [...people, newCoTraveller('child')])} className={addButton}><Plus size={15} aria-hidden />Child</button>
        </div>
      )}
      {people.length > 0 && (
        <>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-cp-input p-3 text-[12px] leading-relaxed text-cp-sub">
            <input type="checkbox" checked={Boolean(form.party_consent)} onChange={(event) => update('party_consent', event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#2563EB]" data-party-consent="" />
            <span>These people asked me to add them. For each child I am the parent or legal guardian, or have their permission. Documents are seen only by our review team and deleted once checked.</span>
          </label>
          {problem(errors.party_consent)}
          <p className="text-[11px] text-cp-sub">{people.length + 1} seats are yours, on top of the open seats. Travellers see how many are with you, not their documents or ages.</p>
        </>
      )}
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
          <p className="text-[12px] text-cp-sub">They travel on the host’s account and have no Caspian Pal profile.</p>
        </>
      )}
      {(party.co_travellers || []).map((person) => <p key={person.name} className="text-cp-ink">{person.name} · {person.relation}</p>)}
      {party.phone && (
        <a href={`tel:${party.phone}`} className="flex min-h-11 items-center gap-2 font-semibold text-cp-link"><Phone size={15} aria-hidden />{party.host_name}: {party.phone}</a>
      )}
    </section>
  );
}
