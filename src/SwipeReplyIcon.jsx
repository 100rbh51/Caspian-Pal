// The round reply icon revealed behind a chat bubble as it is swiped to the right (swipeToReply.js).
// It fades and grows in with the swipe, and turns blue once letting go will reply. The swipe places it
// at the bubble's left edge, level with the bubble (not its quote). Theme tokens, not zinc classes:
// index.css repaints those outside the utility layer, which would hide the blue.
import React from 'react';
import { CornerUpLeft } from 'lucide-react';

export default function SwipeReplyIcon({ attach }) {
  return (
    <span
      ref={attach}
      aria-hidden="true"
      data-swipe-reply-icon=""
      data-armed="false"
      style={{ transform: 'translateY(-50%) scale(0.4)' }}
      className="pointer-events-none absolute left-1 top-1/2 z-0 flex h-8 w-8 items-center justify-center rounded-full bg-cp-raised text-cp-ink opacity-0 data-[armed=true]:bg-[#2563EB] data-[armed=true]:text-[#fff]"
    >
      <CornerUpLeft size={16} strokeWidth={2.2} />
    </span>
  );
}
