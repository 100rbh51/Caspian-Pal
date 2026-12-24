import React, { lazy, Suspense, useState } from 'react';
import ReelCommentsSheet from '../reels/ReelCommentsSheet';
import { useBackLayer } from '../backStack';
import { POST_COMMENT_API } from './homeApi';

const ReportSheet = lazy(() => import('../ReportSheet'));

/**
 * Comments on a post: replies one level deep, likes, @mention suggestions and tappable mentions.
 * The post's author can hide or delete any comment; anyone can report someone else's comment.
 * Back closes the report first, then the sheet.
 */
export default function PostCommentsSheet({
  post, supabase, currentUser, focusCommentId = '', isActive = true, onCountChange, onOpenProfile, onClose
}) {
  const [reporting, setReporting] = useState(null);
  useBackLayer(isActive, () => {
    if (reporting) setReporting(null);
    else onClose();
  });
  return (
    <>
      <ReelCommentsSheet
        reel={post}
        userId={currentUser?.id || ''}
        fallbackUsername={currentUser?.username || ''}
        focusCommentId={focusCommentId}
        onCountChange={onCountChange}
        onOpenProfile={onOpenProfile}
        onClose={onClose}
        api={POST_COMMENT_API}
        noun="post"
        ownerBadge="Author"
        onReport={setReporting}
      />
      {reporting && (
        <Suspense fallback={null}>
          <ReportSheet supabase={supabase} currentUser={currentUser} commentId={reporting.id} subject="comment" onClose={() => setReporting(null)} />
        </Suspense>
      )}
    </>
  );
}
