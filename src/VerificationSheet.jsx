// Government ID verification for members: everyone verifies before hosting or joining a trip.
//   1. Your ID: type, number (checked on the phone), name and date of birth as printed on it.
//   2. Photos: front, back (two-sided IDs) and a live selfie of the face. Each is checked on the
//      phone as it is added (kyc/): the selfie must show one clear face, and the card must read as
//      that ID with the number and the name typed in step 1. Screenshots are turned away. The
//      number is then blacked out, except its last 4, on the copy that is uploaded (kyc/redactBoxes);
//      where the reader can't find it the member covers it by hand before going on.
//   3. Confirm: a summary and consent, then the photos go to a private folder with the check
//      results (submit_govt_id_verification). Every request waits for the safety team, which
//      approves or rejects it; the phone's results only help the reviewer.
// The typed number is never sent: only its last 4 characters and a one-way hash.
// VerificationFlow is the content (Settings shows it on its page); the default export is a sheet.
// Two ways in: "Verify with DigiLocker" (the DigiLocker sign-in once its build settings are in place,
// digilocker.js; until then a document shared from the DigiLocker app and a selfie, reviewed by the
// team), and "Upload government ID + selfie".
import React, { useCallback, useEffect, useRef, useState } from 'react';
import CaspianDatePicker from './components/CaspianDatePicker';
import {
  BadgeCheck, Camera, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Clock3, FileCheck, IdCard, ImagePlus, Lock, RotateCcw, ScanFace, ShieldCheck
} from 'lucide-react';
import { digilockerReady, startDigilocker } from './digilocker';
import {
  DIGILOCKER_ID_TYPES, ID_TYPES, ageOn, cleanNameOnId, digilockerDocRef, formatIdInput, hashIdNumber, idLast4, idTypeLabel, idTypeOf,
  latestAdultDob, maskIdNumber, needsBackPhoto, prepareIdPhoto, validateDob, validateIdNumber, validateNameOnId
} from './idVerification';
import { Sheet } from './travelUi';
import LiveSelfieCamera from './kyc/LiveSelfieCamera';
import MaskEditor from './kyc/MaskEditor';
import { checkBackPhoto, checkIdPhoto, checkSelfie, coverBoxes, findNumberBoxes, liveCameraAvailable, releaseKycEngines } from './kyc/kycEngine';
import { FALLBACK_CODES, combineChecks } from './kyc/kycChecks';
import { ui } from './travelTheme';
import { useBackLayer } from './backStack';
import { isMissingSchemaError } from './tripUtils';
import { OFFLINE_MESSAGE, isNetworkError } from './userMessages';

const BUCKET = 'verification-docs';
const REQUEST_COLUMNS = 'id,status,created_at,reviewed_at,rejection_reason,id_type,id_last4';
// What happens to every request, said the same way wherever it comes up.
const REVIEW_LINE = 'Reviewed by our safety team, usually within 24 hours';
const STEPS = ['details', 'photos', 'confirm'];
const STEP_TITLES = { details: 'Your ID', photos: 'Photos', confirm: 'Check and send' };
const DIGILOCKER_STEP_TITLES = { details: 'Your DigiLocker document', photos: 'Document and selfie', confirm: 'Check and send' };

const dateLabel = (value) => {
  const time = Date.parse(value || '');
  return Number.isFinite(time) ? new Date(time).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

const messageFor = (error, fallback) => {
  if (!error) return fallback;
  if (isNetworkError(error)) return OFFLINE_MESSAGE;
  if (isMissingSchemaError(error)) return 'ID verification is not available right now. Try again in a little while.';
  const text = String(error.message || '').trim();
  // The database explains its own rules in plain words; anything technical gets the fallback.
  return text && text.length < 200 && !/violates|syntax|function|relation|column|jwt|permission denied/i.test(text) ? text : fallback;
};

/** "Verify government ID to host or join trips", shown when a member taps Post a trip or Request to join. */
export function VerifyGateBanner({ intent = 'host' }) {
  return (
    <div data-verify-gate={intent} className="flex items-start gap-3">
      <ShieldCheck size={20} aria-hidden className="mt-0.5 shrink-0 text-cp-link" />
      <div className="min-w-0">
        <p className="text-[15px] font-bold leading-snug text-cp-ink">Verify government ID to {intent === 'join' ? 'join' : 'host'} trips</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-cp-sub">{intent === 'join' ? 'Hosts know who is coming.' : 'Companions know who they’re travelling with.'}</p>
      </div>
    </div>
  );
}

// onOpenPrivacy opens the Privacy Policy at "Your government ID", over this flow so nothing typed is lost.
function PrivacyPoints({ onOpenPrivacy = null }) {
  return (
    <div>
      <ul className="space-y-2 text-xs leading-relaxed text-cp-sub">
        <li className="flex gap-2"><Lock size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-cp-faint" /><span>Your phone blacks out the ID number on card photos before they upload, leaving the last 4 characters. If it can’t find the number, you cover it.</span></li>
        <li className="flex gap-2"><ShieldCheck size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-cp-faint" /><span>Our safety team reviews every ID, and only that team can open your photos.</span></li>
        <li className="flex gap-2"><IdCard size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-cp-faint" /><span>One ID per account. You must be 18 or older.</span></li>
      </ul>
      {onOpenPrivacy && (
        <button type="button" onClick={onOpenPrivacy} data-verify-privacy="" className="mt-1 inline-flex h-11 items-center gap-1 text-xs font-semibold text-cp-link-soft">
          How we protect your ID<ChevronRight size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

function OptionRow({ id, icon: Icon, title, detail, onClick, disabled = false }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-verify-option={id} {...(id === 'id-photos' ? { 'data-verify-start': '' } : {})} className="flex min-h-[64px] w-full items-center gap-3 py-3 text-left transition active:opacity-70 disabled:opacity-50">
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cp-raised text-cp-ink"><Icon size={19} strokeWidth={1.75} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-cp-ink">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-snug text-cp-sub">{detail}</span>
      </span>
      <ChevronRight size={18} aria-hidden className="shrink-0 text-cp-faint" />
    </button>
  );
}

// The two ways to verify. DigiLocker opens its sign-in once API Setu access is set up; until then it
// takes a document shared from the DigiLocker app, reviewed by the team like the ID check.
function VerifyOptions({ userId, retry = false, onDigilockerDocument, onIdPhotos }) {
  const ready = digilockerReady();
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState('');
  const digilocker = async () => {
    if (!ready) {
      onDigilockerDocument();
      return;
    }
    if (opening) return;
    setOpening(true);
    setProblem('');
    try {
      await startDigilocker(userId);
    } catch (openError) {
      setProblem(isNetworkError(openError) ? OFFLINE_MESSAGE : 'DigiLocker could not open. Try again, or upload your ID and a selfie.');
    } finally {
      setOpening(false);
    }
  };
  return (
    <div data-digilocker={ready ? 'ready' : 'document'}>
      <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
        <OptionRow
          id="digilocker"
          icon={FileCheck}
          title={opening ? 'Opening DigiLocker…' : 'Verify with DigiLocker'}
          detail={ready ? 'Sign in to DigiLocker and share your ID.' : 'Share an Aadhaar, PAN or driving licence from the DigiLocker app.'}
          disabled={opening}
          onClick={() => void digilocker()}
        />
        <OptionRow id="id-photos" icon={IdCard} title={retry ? 'Try again with your ID + selfie' : 'Upload government ID + selfie'} detail="Photos of your ID and a live selfie." onClick={onIdPhotos} />
      </div>
      {problem && <p role="alert" className="mt-2 text-xs text-cp-danger">{problem}</p>}
    </div>
  );
}

function StatusCard({ tone, icon: Icon, title, children }) {
  const tones = {
    good: 'text-cp-good',
    wait: 'text-cp-link',
    bad: 'text-cp-danger',
    neutral: 'text-cp-link'
  };
  return (
    <div role="status" className={`flex items-start gap-3 ${tones[tone]}`}>
      <Icon size={22} className="shrink-0" />
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-cp-ink">{title}</p>
        <div className="mt-0.5 text-[13px] leading-relaxed text-cp-sub">{children}</div>
      </div>
    </div>
  );
}

const CHECK_TONES = { passed: 'text-cp-good', failed: 'text-cp-danger', checking: 'text-cp-sub' };

// status: 'checking' | 'passed' | 'failed' | 'unchecked' (no check could run here) | 'fallback'
// (a person will check it). live: the selfie, taken with the in-app camera where it can open.
function PhotoTile({ kind, label, hint, capture, live = false, cameraHint, photo, busy, onPick, onFallback }) {
  const inputRef = useRef(null);
  const [camera, setCamera] = useState(false);
  const Icon = kind === 'selfie' ? ScanFace : IdCard;
  const status = photo?.error ? 'failed' : photo?.status || '';
  const note = photo?.error || photo?.message || hint;
  const open = () => {
    if (live && liveCameraAvailable()) setCamera(true);
    else inputRef.current?.click();
  };
  return (
    <div className="min-w-0" data-verify-tile={kind} data-check={status || 'empty'}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture={capture}
        className="hidden"
        data-verify-photo={kind}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) onPick(kind, file);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={open}
        aria-label={photo?.url ? `Retake: ${label}` : `Take a photo: ${label}`}
        className={`relative flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-xl border text-center transition active:scale-[0.98] ${status === 'failed' ? 'border-rose-500/50 bg-rose-500/[0.06]' : status === 'passed' ? 'border-emerald-500/40' : photo?.url ? 'border-white/[0.12]' : 'border-dashed border-white/[0.16] bg-cp-input'}`}
      >
        {photo?.url ? (
          <>
            <img decoding="async" src={photo.url} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-semibold text-white"><RotateCcw size={10} />Retake</span>
            {status === 'checking' && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/45">
                <span aria-hidden className="h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              </span>
            )}
            {status === 'passed' && <span className="absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white"><CheckCircle2 size={12} /></span>}
            {status === 'failed' && <span className="absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white"><CircleAlert size={12} /></span>}
          </>
        ) : (
          <>
            {busy ? <span className="text-[11px] text-cp-sub">Preparing…</span> : <Icon size={22} className="text-cp-link" />}
            <span className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-cp-ink"><Camera size={11} />Take photo</span>
          </>
        )}
      </button>
      <p className="mt-1 text-[12px] font-semibold text-cp-ink">{label}</p>
      <p role={status === 'failed' ? 'alert' : undefined} data-check-note="" className={`text-[11px] leading-snug ${CHECK_TONES[status] || 'text-cp-faint'}`}>{note}</p>
      {status === 'failed' && photo?.fallbackOk && (
        <button type="button" data-verify-fallback={kind} onClick={() => onFallback(kind)} className="mt-0.5 min-h-11 text-left text-[11px] font-semibold text-cp-link-soft">
          Ask a person to check it instead
        </button>
      )}
      {camera && (
        <LiveSelfieCamera
          hint={cameraHint}
          onCancel={() => setCamera(false)}
          onCapture={(blob) => { setCamera(false); onPick(kind, blob); }}
          onUseCameraApp={() => { setCamera(false); inputRef.current?.click(); }}
        />
      )}
    </div>
  );
}

const emptyForm = () => ({ type: 'driving_licence', number: '', name: '', dob: '' });

// A unique prefix for one submission's photo names, and the time it was sent.
const uploadStamp = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const nowIso = () => new Date().toISOString();

/**
 * intent: 'host' | 'join' (shows the gate banner), 'settings' or 'notice'.
 * onVerified(): the member turned out to be verified (the app updates its copy of the profile).
 * onContinue(): "Continue" once verified (e.g. on to Post a trip).
 * onBackLayer: whether Android back steps back through the form (the sheet; Settings handles its own).
 */
export function VerificationFlow({ supabase, userId, intent = 'settings', onVerified, onContinue, onClose, onBusyChange, backLayer = false, onOpenPrivacy = null }) {
  const [state, setState] = useState('loading');
  const [verified, setVerified] = useState(false);
  const [requests, setRequests] = useState([]);
  const [step, setStep] = useState('');
  // 'id': photos of the card and a selfie. 'digilocker': a document shared from the DigiLocker app.
  const [mode, setMode] = useState('id');
  const [docUri, setDocUri] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [touched, setTouched] = useState({});
  const [photos, setPhotos] = useState({});
  const [profileName, setProfileName] = useState('');
  // Failed checks per photo: after two, a reader mistake can go to a person instead.
  const failsRef = useRef({});
  const checkRunRef = useRef({});
  const [preparing, setPreparing] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const photosRef = useRef(photos);
  useEffect(() => { photosRef.current = photos; }, [photos]);
  useEffect(() => () => Object.values(photosRef.current).forEach((photo) => photo?.url && URL.revokeObjectURL(photo.url)), []);
  useEffect(() => () => { void releaseKycEngines(); }, []);
  useEffect(() => { onBusyChange?.(Boolean(busy)); }, [busy, onBusyChange]);
  // The parent may hand down a new callback on every render; that must not reload the status.
  const onVerifiedRef = useRef(onVerified);
  useEffect(() => { onVerifiedRef.current = onVerified; }, [onVerified]);

  const load = useCallback(async () => {
    const [profileResult, requestResult] = await Promise.all([
      supabase.from('profiles').select('is_verified,full_name').eq('id', userId).maybeSingle(),
      supabase.from('verification_requests').select(REQUEST_COLUMNS).eq('user_id', userId).order('created_at', { ascending: false }).limit(5)
    ]);
    const loadError = profileResult.error || requestResult.error;
    if (loadError) {
      console.error('Verification status load error:', loadError.message);
      setState(isMissingSchemaError(loadError) ? 'missing' : 'error');
      return;
    }
    const isVerified = Boolean(profileResult.data?.is_verified);
    setVerified(isVerified);
    setProfileName(String(profileResult.data?.full_name || ''));
    setRequests(requestResult.data || []);
    setState('ready');
    if (isVerified) onVerifiedRef.current?.();
  }, [supabase, userId]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  // A DigiLocker check that finishes while this is open (App handles the return) shows at once.
  useEffect(() => {
    const reload = () => { void load(); };
    window.addEventListener('caspian:verification-changed', reload);
    return () => window.removeEventListener('caspian:verification-changed', reload);
  }, [load]);

  const latest = requests[0] || null;
  const pending = requests.find((row) => row.status === 'pending' && row.id_type) || null;
  const lastDecision = !pending && latest && ['rejected', 'revoked'].includes(latest.status) && latest.rejection_reason !== 'Replaced by a government ID check.' ? latest : null;
  const digilockerMode = mode === 'digilocker';
  const typeOptions = digilockerMode ? ID_TYPES.filter((type) => DIGILOCKER_ID_TYPES.includes(type.key)) : ID_TYPES;
  const typeInfo = idTypeOf(form.type);
  const number = validateIdNumber(form.type, form.number);
  const nameError = validateNameOnId(form.name);
  const dobError = validateDob(form.dob);
  const docRef = digilockerDocRef(docUri, form.type);
  const twoSided = !digilockerMode && needsBackPhoto(form.type);
  const photoKinds = digilockerMode ? ['document', 'selfie'] : twoSided ? ['front', 'back', 'selfie'] : ['front', 'selfie'];
  const stepTitles = digilockerMode ? DIGILOCKER_STEP_TITLES : STEP_TITLES;
  const ACCEPTED = ['passed', 'unchecked', 'fallback'];
  const photosMissing = photoKinds.filter((kind) => !photos[kind]?.blob || photos[kind]?.error || photos[kind]?.status === 'failed').length;
  const photosChecking = photoKinds.some((kind) => photos[kind]?.status === 'checking');
  // A card photo whose number was not found waits until the member has covered it.
  const needsCover = (kind) => (kind === 'front' || kind === 'document') && Boolean(photos[kind]?.safe) && !photos[kind].found && !photos[kind].manual?.length;
  const uncovered = photoKinds.filter(needsCover);
  const photosReady = photosMissing === 0 && uncovered.length === 0 && photoKinds.every((kind) => ACCEPTED.includes(photos[kind]?.status) && photos[kind]?.safe);
  // What the card check compares against; a change sends the card through the check again.
  const cardKind = digilockerMode ? 'document' : 'front';
  const cardInput = `${form.type}|${number.normalized || ''}|${cleanNameOnId(form.name)}|${profileName}`;
  const autoChecks = combineChecks(photoKinds.map((kind) => photos[kind]?.checks), { manualFallback: photoKinds.some((kind) => photos[kind]?.status === 'fallback') });

  const stepBack = () => {
    if (busy) return;
    setError('');
    const index = STEPS.indexOf(step);
    if (index > 0) setStep(STEPS[index - 1]);
    else if (step) setStep('');
    else onClose?.();
  };
  useBackLayer(backLayer, stepBack);

  const setField = (key, value) => {
    setForm((current) => (key === 'type' ? { ...current, type: value, number: '' } : { ...current, [key]: value }));
    setError('');
  };

  // Runs the photo's automatic check. Only the newest run for a photo may write its result.
  const runCheck = async (kind, blob, input) => {
    const run = (checkRunRef.current[kind] || 0) + 1;
    checkRunRef.current[kind] = run;
    setPhotos((current) => (current[kind]?.blob === blob
      ? { ...current, [kind]: { ...current[kind], status: 'checking', message: kind === 'selfie' ? 'Looking for your face…' : kind === 'back' ? 'Checking the photo…' : 'Reading your ID…', fallbackOk: false } }
      : current));
    let verdict;
    try {
      if (kind === 'selfie') verdict = await checkSelfie(blob);
      else if (kind === 'back') verdict = await checkBackPhoto(blob);
      else verdict = await checkIdPhoto(blob, { type: form.type, number: number.normalized, name: cleanNameOnId(form.name), profileName, allowScreen: kind === 'document' });
    } catch (checkError) {
      console.warn('Photo check error:', checkError?.message || checkError);
      verdict = { ok: true, unavailable: true, message: 'We could not check this photo on this phone, so a person will look at it.', checks: {} };
    }
    // The copy that will be uploaded, with the number covered on anything but the selfie.
    let cover = { boxes: [], found: false };
    let safe = null;
    const manual = photosRef.current[kind]?.blob === blob ? photosRef.current[kind]?.manual || [] : [];
    try {
      if (kind !== 'selfie') cover = await findNumberBoxes(blob, { type: form.type, number: number.normalized });
      safe = await coverBoxes(blob, [...cover.boxes, ...manual]);
    } catch (coverError) {
      console.warn('Photo cover error:', coverError?.message || coverError);
    }
    if (checkRunRef.current[kind] !== run) return;
    const url = safe ? URL.createObjectURL(safe) : '';
    const fails = verdict.ok ? 0 : (failsRef.current[kind] || 0) + 1;
    failsRef.current[kind] = fails;
    setPhotos((current) => (current[kind]?.blob === blob
      ? {
        ...current,
        [kind]: {
          ...current[kind],
          status: verdict.ok ? (verdict.unavailable ? 'unchecked' : 'passed') : 'failed',
          message: verdict.message,
          code: verdict.code || '',
          checks: verdict.checks || {},
          input,
          safe,
          url: url || current[kind].url,
          auto: cover.boxes,
          found: cover.found,
          manual,
          error: safe ? '' : 'This photo could not be prepared. Take it again.',
          fallbackOk: !verdict.ok && FALLBACK_CODES.has(verdict.code) && fails >= 2
        }
      }
      : current));
  };

  const pickPhoto = async (kind, file) => {
    setPreparing(kind);
    let blob = null;
    try {
      const prepared = await prepareIdPhoto(file);
      blob = prepared.blob;
      setPhotos((current) => {
        if (current[kind]?.url) URL.revokeObjectURL(current[kind].url);
        // Nothing is shown until the number is covered.
        return { ...current, [kind]: { blob, url: '', error: '', status: 'checking', message: '' } };
      });
    } catch (photoError) {
      setPhotos((current) => ({ ...current, [kind]: { ...current[kind], error: photoError.message || 'This photo could not be used. Take it again.' } }));
    } finally {
      setPreparing('');
    }
    if (blob) await runCheck(kind, blob, kind === 'selfie' ? '' : cardInput);
  };

  const [editing, setEditing] = useState('');
  const saveCover = async (kind, manual) => {
    setEditing('');
    const photo = photosRef.current[kind];
    if (!photo?.blob) return;
    try {
      const safe = await coverBoxes(photo.blob, [...(photo.auto || []), ...manual]);
      setPhotos((current) => {
        if (current[kind]?.blob !== photo.blob) return current;
        if (current[kind].url) URL.revokeObjectURL(current[kind].url);
        return { ...current, [kind]: { ...current[kind], safe, manual, url: URL.createObjectURL(safe) } };
      });
    } catch (coverError) {
      setError(coverError.message);
    }
  };

  // A person checks it instead: the photo goes with the request, which waits for the team.
  const sendToPerson = (kind) => {
    setPhotos((current) => ({ ...current, [kind]: { ...current[kind], status: 'fallback', message: 'A person will check this photo.', fallbackOk: false } }));
  };

  // Back on the photos step after changing the details: check the card again against them.
  useEffect(() => {
    if (step !== 'photos') return undefined;
    const kind = photoKinds.find((name) => {
      const photo = photos[name];
      return name !== 'selfie' && photo?.blob && photo.status !== 'checking' && photo.status !== 'fallback' && photo.input !== cardInput;
    });
    if (!kind) return undefined;
    const timer = window.setTimeout(() => { void runCheck(kind, photos[kind].blob, cardInput); }, 0);
    return () => window.clearTimeout(timer);
  });

  const start = (nextMode) => {
    setError('');
    setMode(nextMode);
    if (nextMode === 'digilocker' && !DIGILOCKER_ID_TYPES.includes(form.type)) setForm((current) => ({ ...current, type: 'aadhaar', number: '' }));
    setStep('details');
  };

  const goPhotos = () => {
    setTouched({ number: true, name: true, dob: true, uri: true });
    if (!number.ok || nameError || dobError || (digilockerMode && !docRef.ok)) return;
    setStep('photos');
  };

  const submit = async () => {
    if (busy || !consent || !photosReady || !number.ok) return;
    setError('');
    try {
      setBusy('Checking your ID…');
      const hash = await hashIdNumber(form.type, number.normalized);
      const stamp = uploadStamp();
      const paths = {};
      for (const [index, kind] of photoKinds.entries()) {
        setBusy(`Uploading photo ${index + 1} of ${photoKinds.length}…`);
        const path = `${userId}/${stamp}-${kind}.jpg`;
        const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, photos[kind].safe, { contentType: 'image/jpeg', upsert: false, cacheControl: '0' });
        if (uploadError) throw Object.assign(uploadError, { photoUpload: true });
        paths[kind] = path;
      }
      setBusy('Sending for review…');
      const shared = {
        p_id_type: form.type,
        p_full_name: cleanNameOnId(form.name),
        p_dob: form.dob,
        p_id_last4: idLast4(number.normalized),
        p_id_hash: hash,
        p_selfie_path: paths.selfie,
        p_consent: true,
        p_auto_checks: autoChecks
      };
      const { data, error: submitError } = digilockerMode
        ? await supabase.rpc('submit_digilocker_document', { ...shared, p_document_path: paths.document, p_document_ref: docRef.ref })
        : await supabase.rpc('submit_govt_id_verification', { ...shared, p_front_path: paths.front, p_back_path: paths.back || null });
      if (submitError) throw submitError;
      const sent = { status: 'pending', id_type: form.type, id_last4: idLast4(number.normalized), created_at: nowIso(), ...(data || {}) };
      setRequests((rows) => [sent, ...rows]);
      if (sent.status === 'approved' || data?.is_verified) {
        setVerified(true);
        onVerifiedRef.current?.();
        window.dispatchEvent(new Event('caspian:verification-changed'));
      }
      failsRef.current = {};
      setForm(emptyForm());
      setDocUri('');
      setMode('id');
      setConsent(false);
      setStep('');
    } catch (submitError) {
      console.error('ID verification error:', submitError?.message || submitError);
      setError(submitError?.photoUpload
        ? (isNetworkError(submitError) ? OFFLINE_MESSAGE : 'The photos could not be uploaded. Check your connection and try again.')
        : messageFor(submitError, 'Could not send your ID for review. Try again.'));
      if (submitError?.code === '23505' && /already being reviewed/i.test(submitError.message || '')) void load();
    } finally {
      setBusy('');
    }
  };

  if (state === 'loading') return <p className="py-6 text-center text-sm text-cp-faint">Checking your verification…</p>;
  if (state === 'missing') return <p className="py-6 text-center text-sm text-cp-faint">ID verification is not available right now. Try again in a little while.</p>;
  if (state === 'error') {
    return (
      <p className="py-6 text-center text-sm text-cp-faint">
        Could not load your verification. <button type="button" onClick={() => { setState('loading'); void load(); }} className="font-semibold text-cp-link">Try again</button>
      </p>
    );
  }

  // ---------- Status (and the start button) ----------
  if (!step) {
    return (
      <div className="space-y-4" data-verify-view={verified ? 'verified' : pending ? 'pending' : 'start'}>
        {verified ? (
          <StatusCard tone="good" icon={BadgeCheck} title="Your government ID is verified">
            You can host trips and ask to join trips. Travellers see the blue badge on your profile.
          </StatusCard>
        ) : pending ? (
          <StatusCard tone="wait" icon={Clock3} title="ID check in progress">
            {idTypeLabel(pending.id_type)} ending {pending.id_last4}, sent {dateLabel(pending.created_at)}. {REVIEW_LINE}. You will get a notification.
          </StatusCard>
        ) : (
          <>
            {(intent === 'host' || intent === 'join') && <VerifyGateBanner intent={intent} />}
            {lastDecision && (
              <StatusCard tone="bad" icon={CircleAlert} title={lastDecision.status === 'revoked' ? 'Your verified badge was removed' : 'Your last ID check was not approved'}>
                {lastDecision.rejection_reason || 'Try again with clear, well-lit photos.'}
              </StatusCard>
            )}
            {intent !== 'host' && intent !== 'join' && !lastDecision && (
              <StatusCard tone="neutral" icon={ShieldCheck} title="Verify your government ID">
                Needed to host or join trips. {REVIEW_LINE}.
              </StatusCard>
            )}
            <VerifyOptions userId={userId} retry={Boolean(lastDecision)} onDigilockerDocument={() => start('digilocker')} onIdPhotos={() => start('id')} />
            <PrivacyPoints onOpenPrivacy={onOpenPrivacy} />
          </>
        )}
        {(verified || pending) && (
          <div className="grid gap-2">
            {verified && onContinue && <button type="button" onClick={onContinue} className={`${ui.primary} h-12 w-full text-[15px]`}>Continue</button>}
            {onClose && <button type="button" onClick={onClose} className={`${ui.secondary} h-11 w-full text-sm`}>Done</button>}
          </div>
        )}
      </div>
    );
  }

  const stepNumber = STEPS.indexOf(step) + 1;
  return (
    <div className="space-y-4" data-verify-step={step}>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Back" disabled={Boolean(busy)} onClick={stepBack} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-cp-sub disabled:opacity-40 cp-hit"><ChevronLeft size={17} /></button>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-cp-faint">Step {stepNumber} of 3</p>
          <p className="text-sm font-bold text-cp-ink">{stepTitles[step]}</p>
        </div>
        <span aria-hidden className="flex gap-1">
          {STEPS.map((name, index) => <span key={name} className={`h-1.5 w-5 rounded-full ${index < stepNumber ? 'bg-[#2563EB]' : 'bg-white/[0.1]'}`} />)}
        </span>
      </div>

      {step === 'details' && (
        <div className="space-y-4">
          {digilockerMode && (
            <p data-digilocker-intro="" className="text-[13px] leading-relaxed text-cp-sub">Open the DigiLocker app and find the document under Issued documents. Enter its details as shown there.</p>
          )}
          <fieldset className="min-w-0">
            <legend className={ui.label}>{digilockerMode ? 'Document' : 'Type of ID'}</legend>
            <div className="mt-1 grid grid-cols-2 gap-2 min-[380px]:grid-cols-3">
              {typeOptions.map((type) => (
                <button
                  key={type.key}
                  type="button"
                  aria-pressed={form.type === type.key}
                  onClick={() => setField('type', type.key)}
                  className={`h-11 truncate rounded-xl border px-2 text-xs font-semibold transition active:scale-95 ${form.type === type.key ? 'border-[#2563EB] bg-[#2563EB] text-white' : 'border-white/[0.08] bg-cp-input text-cp-ink hover:border-white/[0.16]'} cp-hit`}
                >
                  {type.label}
                </button>
              ))}
            </div>
          </fieldset>
          <p data-verify-recommend="" className="text-[12px] leading-relaxed text-cp-sub">For now we recommend a driving licence, passport or voter ID.</p>
          <label className={ui.label}>
            {typeInfo?.label} number
            <input
              value={form.number}
              inputMode={form.type === 'aadhaar' ? 'numeric' : 'text'}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => setField('number', formatIdInput(form.type, event.target.value))}
              onBlur={() => setTouched((current) => ({ ...current, number: true }))}
              placeholder={typeInfo?.placeholder}
              aria-invalid={Boolean(touched.number && !number.ok)}
              data-verify-field="number"
              className={`${ui.input} mt-1 font-mono tracking-wider`}
            />
            <span className={`mt-1 block text-[11px] font-normal ${touched.number && !number.ok ? 'text-cp-danger' : number.ok ? 'text-cp-good' : 'text-cp-faint'}`}>
              {touched.number && !number.ok ? number.error : number.ok ? `Looks right. Only ${maskIdNumber(form.type, number.normalized)} is kept.` : typeInfo?.hint}
            </span>
          </label>
          <label className={ui.label}>
            Full name on the ID
            <input
              value={form.name}
              maxLength={100}
              autoComplete="name"
              onChange={(event) => setField('name', event.target.value)}
              onBlur={() => setTouched((current) => ({ ...current, name: true }))}
              placeholder="As printed, like Kabir Singh"
              aria-invalid={Boolean(touched.name && nameError)}
              data-verify-field="name"
              className={`${ui.input} mt-1`}
            />
            {touched.name && nameError && <span className="mt-1 block text-[11px] font-normal text-cp-danger">{nameError}</span>}
          </label>
          <label className={ui.label}>
            Date of birth on the ID
            <CaspianDatePicker
              label="Date of birth"
              value={form.dob}
              min="1916-01-01"
              max={latestAdultDob()}
              startInYears
              onChange={(next) => setField('dob', next)}
              onBlur={() => setTouched((current) => ({ ...current, dob: true }))}
              aria-invalid={Boolean(touched.dob && dobError)}
              data-verify-field="dob"
              className={`${ui.input} mt-1 w-full`}
            />
            <span className={`mt-1 block text-[11px] font-normal ${touched.dob && dobError ? 'text-cp-danger' : 'text-cp-faint'}`}>
              {touched.dob && dobError ? dobError : 'You must be 18 or older.'}
            </span>
          </label>
          {digilockerMode && (
            <label className={ui.label}>
              DigiLocker URI <span className="font-normal text-cp-faint">(optional)</span>
              <input
                value={docUri}
                maxLength={120}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(event) => { setDocUri(event.target.value.trim()); setError(''); }}
                onBlur={() => setTouched((current) => ({ ...current, uri: true }))}
                placeholder="in.gov.uidai-ADHAR-…"
                aria-invalid={Boolean(touched.uri && !docRef.ok)}
                data-verify-field="uri"
                className={`${ui.input} mt-1 font-mono text-[13px]`}
              />
              <span className={`mt-1 block text-[11px] font-normal ${touched.uri && !docRef.ok ? 'text-cp-danger' : 'text-cp-faint'}`}>
                {touched.uri && !docRef.ok ? docRef.error : 'In the document’s details in DigiLocker. We keep only the issuer and type.'}
              </span>
            </label>
          )}
          <button type="button" onClick={goPhotos} className={`${ui.primary} h-12 w-full text-[15px]`}>Continue to photos</button>
        </div>
      )}

      {step === 'photos' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {digilockerMode ? (
              <PhotoTile kind="document" label="DigiLocker document" hint="A screenshot of it in the DigiLocker app." photo={photos.document} busy={preparing === 'document'} onPick={pickPhoto} onFallback={sendToPerson} />
            ) : (
              <>
                <PhotoTile kind="front" label="Front of ID" hint="All four corners, no glare." capture="environment" photo={photos.front} busy={preparing === 'front'} onPick={pickPhoto} onFallback={sendToPerson} />
                {twoSided && <PhotoTile kind="back" label="Back of ID" hint="The side with the address." capture="environment" photo={photos.back} busy={preparing === 'back'} onPick={pickPhoto} onFallback={sendToPerson} />}
              </>
            )}
            <PhotoTile
              kind="selfie"
              label="Live selfie"
              hint="Just your face. Keep the ID out of the picture."
              capture="user"
              live
              cameraHint="Your face inside the oval. Keep the ID out of the picture."
              photo={photos.selfie}
              busy={preparing === 'selfie'}
              onPick={pickPhoto}
              onFallback={sendToPerson}
            />
          </div>
          {photoKinds.filter((kind) => kind !== 'selfie' && photos[kind]?.safe).map((kind) => (
            <div key={kind} data-cover-row={kind} data-covered={needsCover(kind) ? 'no' : 'yes'} className="flex items-center justify-between gap-3">
              <p className={`text-[12px] leading-snug ${needsCover(kind) ? 'text-cp-danger' : 'text-cp-sub'}`}>
                {kind === 'back' ? 'Back: ' : ''}{needsCover(kind) ? 'We couldn’t find the number. Cover it to continue.' : photos[kind].found || photos[kind].manual?.length ? 'Number covered. Check the photo.' : 'If the number, a QR code or a barcode shows, cover it.'}
              </p>
              <button type="button" data-cover-open={kind} onClick={() => setEditing(kind)} className="min-h-11 shrink-0 text-[12px] font-semibold text-cp-link-soft">{needsCover(kind) ? 'Cover number' : 'Cover more'}</button>
            </div>
          ))}
          {editing && photos[editing]?.blob && (
            <MaskEditor blob={photos[editing].blob} auto={photos[editing].auto || []} initial={photos[editing].manual || []} onCancel={() => setEditing('')} onDone={(manual) => void saveCover(editing, manual)} />
          )}
          <ul className="space-y-1 text-[12px] leading-relaxed text-cp-sub">
            {(digilockerMode
              ? ['Show the whole document, with your photo and name easy to read.', 'Cover the number, any QR code and any barcode.', 'Your face in the selfie should match the photo on the document.']
              : ['Use the original card, not a photocopy or a screen.', 'Good light, with the text easy to read.', 'Cover any QR code or barcode: they can hold your details.', 'Your face in the selfie should match the photo on the ID.']
            ).map((tip) => <li key={tip}>{tip}</li>)}
          </ul>
          <button type="button" data-verify-photos-next="" disabled={!photosReady || Boolean(preparing) || photosChecking} onClick={() => setStep('confirm')} className={`${ui.primary} h-12 w-full text-[15px]`}>
            <ImagePlus size={17} />{photosChecking ? 'Checking photos…' : photosReady ? 'Continue' : !photosMissing && uncovered.length ? 'Cover the ID number' : photosMissing ? `${photoKinds.some((kind) => photos[kind]?.status === 'failed') ? 'Retake' : 'Add'} ${photosMissing} photo${photosMissing === 1 ? '' : 's'}` : 'Continue'}
          </button>
        </div>
      )}

      {step === 'confirm' && (
        <div className="space-y-4">
          <dl className="divide-y divide-white/[0.06] border-y border-white/[0.06] text-[13px]">
            {[
              ...(digilockerMode ? [['From', 'DigiLocker app']] : []),
              ['ID', idTypeLabel(form.type)],
              ['Number', maskIdNumber(form.type, number.normalized)],
              ['Name', cleanNameOnId(form.name)],
              ['Date of birth', `${dateLabel(form.dob)} · ${ageOn(form.dob)} years`]
            ].map(([term, value]) => (
              <div key={term} className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-cp-sub">{term}</dt>
                <dd className="min-w-0 truncate text-right font-semibold tabular-nums text-cp-ink">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="grid grid-cols-3 gap-2">
            {photoKinds.map((kind) => (
              <img decoding="async" key={kind} src={photos[kind]?.url} alt={kind === 'selfie' ? 'Selfie' : kind === 'document' ? 'DigiLocker document' : `${kind === 'front' ? 'Front' : 'Back'} of ID`} className="aspect-[4/3] w-full rounded-lg object-cover" />
            ))}
          </div>
          <div data-verify-checks="person">
            <p className="mb-1 text-[12px] font-semibold text-cp-sub">Photo checks on this phone</p>
            <ul className="divide-y divide-white/[0.06] border-y border-white/[0.06] text-[13px]">
              {[
                ['Selfie', autoChecks.face_verified ? 'One clear face' : photos.selfie?.status === 'fallback' ? 'A person will check' : 'Not checked here', autoChecks.face_verified],
                [digilockerMode ? 'Document' : 'ID', autoChecks.ocr_doc_matched ? `${idTypeLabel(form.type)} read` : photos[cardKind]?.status === 'fallback' ? 'A person will check' : 'Not checked here', autoChecks.ocr_doc_matched],
                ['Number', autoChecks.id_number_matched ? 'Matches' : 'Not checked', autoChecks.id_number_matched],
                ['Name', autoChecks.name_matched ? 'Matches' : 'Not checked', autoChecks.name_matched]
              ].map(([term, value, ok]) => (
                <li key={term} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-cp-sub">{term}</span>
                  <span className={`flex items-center gap-1.5 font-semibold ${ok ? 'text-cp-good' : 'text-cp-faint'}`}>{ok && <CheckCircle2 size={14} aria-hidden />}{value}</span>
                </li>
              ))}
            </ul>
            <p data-verify-review-line="" className="mt-2 text-[12px] leading-relaxed text-cp-sub">{REVIEW_LINE}. Your profile shows the blue badge once it is approved.</p>
          </div>
          <label className="flex cursor-pointer items-start gap-3 py-1">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} data-verify-consent className="mt-0.5 h-4 w-4 shrink-0 accent-[#2563EB]" />
            <span className="text-xs leading-relaxed text-cp-ink-2">
              {digilockerMode
                ? 'This is my own document from DigiLocker. I have checked that its number is covered. I agree that Caspian Pal checks it and my selfie, and that the team may review them.'
                : 'This is my own government ID and I have checked that its number is covered. I agree that Caspian Pal checks these photos on this phone and that its safety team reviews them.'}
            </span>
          </label>
          {error && <p role="alert" className="text-xs text-cp-danger">{error}</p>}
          <button type="button" data-verify-submit disabled={!consent || Boolean(busy)} onClick={() => void submit()} className={`${ui.primary} h-12 w-full text-[15px]`}>
            <ShieldCheck size={17} />{busy || 'Send for review'}
          </button>
          <PrivacyPoints onOpenPrivacy={onOpenPrivacy} />
        </div>
      )}
    </div>
  );
}

export default function VerificationSheet({ supabase, userId, intent = 'settings', onClose, onVerified, onContinue, onOpenLegal = null }) {
  const [busy, setBusy] = useState(false);
  const title = intent === 'join' ? 'Verify to join trips' : intent === 'host' ? 'Verify to host trips' : 'ID verification';
  return (
    <Sheet title={title} onClose={onClose} busy={busy}>
      <div className="pt-1">
        <VerificationFlow
          supabase={supabase}
          userId={userId}
          intent={intent}
          onClose={onClose}
          onVerified={onVerified}
          onContinue={onContinue}
          onBusyChange={setBusy}
          backLayer
          onOpenPrivacy={onOpenLegal ? () => onOpenLegal('privacy', 'government-id') : null}
        />
      </div>
    </Sheet>
  );
}
