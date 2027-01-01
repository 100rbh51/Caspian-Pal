import React, { useEffect, useMemo, useState } from 'react';
import { Globe2, Lock, Users } from 'lucide-react';
import { Sheet } from '../travelUi';
import { ui } from '../travelTheme';
import { userError } from '../userMessages';
import { DEFAULT_CATEGORY, REEL_CAPTION_MAX, editedHashtags, fetchAccountPrivate, updateReelDetails } from './reelsApi';
import MentionInput from './MentionInput';
import TopicPicker from '../components/TopicPicker';
import { Choice } from './ReelTiles';

/**
 * Edit Reel, for its owner: caption (with @mention suggestions; hashtags follow it), category
 * and who can watch. A private account's Reels are always for followers only.
 */
export default function ReelEditSheet({ reel, userId, onSaved, onClose }) {
  const startVisibility = ['followers', 'private'].includes(reel.visibility) ? reel.visibility : 'public';
  const [caption, setCaption] = useState(reel.caption || '');
  const [category, setCategory] = useState(reel.category || DEFAULT_CATEGORY);
  const [visibility, setVisibility] = useState(startVisibility);
  const [privateAccount, setPrivateAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void fetchAccountPrivate(userId).then((isPrivate) => {
      if (!cancelled && isPrivate) setPrivateAccount(true);
    });
    return () => { cancelled = true; };
  }, [userId]);

  const chosenVisibility = privateAccount && visibility === 'public' ? 'followers' : visibility;
  const tags = useMemo(() => editedHashtags(reel, caption), [reel, caption]);
  const changed = caption.trim() !== (reel.caption || '').trim() || category !== reel.category || chosenVisibility !== startVisibility;

  const save = async () => {
    if (busy || !changed) return;
    setBusy(true);
    setError('');
    const { reel: saved, error: saveError, missing } = await updateReelDetails({
      reelId: reel.id,
      caption: caption.trim(),
      category,
      visibility: chosenVisibility
    });
    setBusy(false);
    if (saveError) {
      setError(missing ? 'Editing Reels is being set up. Check back in a few minutes.' : userError('Your changes could not be saved.', saveError));
      return;
    }
    onSaved(saved || { caption: caption.trim(), category, visibility: chosenVisibility, hashtags: tags });
  };

  return (
    <Sheet
      title="Edit Reel"
      onClose={onClose}
      busy={busy}
      footer={(
        <div className="mb-1 flex gap-2">
          <button type="button" disabled={busy} onClick={onClose} className={`${ui.secondary} h-11 flex-1 text-sm`}>Cancel</button>
          <button type="button" disabled={busy || !changed} onClick={() => void save()} className={`${ui.primary} h-11 flex-1 text-sm`}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
    >
      <div className="space-y-5 pb-2 pt-1">
        <div>
          <MentionInput
            multiline
            userId={userId}
            value={caption}
            onChange={(text) => setCaption(text.slice(0, REEL_CAPTION_MAX))}
            maxLength={REEL_CAPTION_MAX}
            rows={5}
            aria-label="Caption"
            placeholder="Write a caption. Add #hashtags and @mentions."
            className={ui.textarea}
          />
          <span className="mt-1 block text-right text-[11px] text-cp-faint">{caption.length}/{REEL_CAPTION_MAX}</span>
          {tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1.5" aria-label="Hashtags">
              {tags.map((tag) => <span key={tag} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-cp-ink">#{tag}</span>)}
            </div>
          )}
        </div>

        <TopicPicker caption={caption} onCaption={setCaption} maxLength={REEL_CAPTION_MAX} category={category} onCategory={setCategory} keep={reel.category} />

        <fieldset className="m-0 border-0 p-0">
          <legend className={ui.label}>Who can watch</legend>
          <div role="radiogroup" aria-label="Who can watch" className="mt-2 flex gap-2">
            {startVisibility === 'private' && (
              <Choice selected={chosenVisibility === 'private'} onClick={() => setVisibility('private')} icon={Lock} title="Only me" note="No one else" />
            )}
            <Choice selected={chosenVisibility === 'public'} disabled={privateAccount} onClick={() => setVisibility('public')} icon={Globe2} title="Public" note="Anyone on Caspian Pal" />
            <Choice selected={chosenVisibility === 'followers'} onClick={() => setVisibility('followers')} icon={Users} title="Followers only" note="People who follow you" />
          </div>
          <p className="m-0 mt-1.5 flex items-center gap-1 text-[11px] text-cp-faint">
            <Lock size={11} aria-hidden /> {privateAccount ? 'Your account is private, so your Reels are for followers only.' : 'A private account always shares with followers only.'}
          </p>
        </fieldset>

        {error && <p role="alert" className="m-0 text-xs text-rose-300">{error}</p>}
      </div>
    </Sheet>
  );
}
