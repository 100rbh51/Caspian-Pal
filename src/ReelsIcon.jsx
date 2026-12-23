import { Play } from 'lucide-react';

// The Reels icon everywhere in the app: lucide's rounded play triangle on the same 24px grid and
// stroke as the other icons. `filled` paints it in the current colour (the open Reels tab);
// otherwise it is an outline.
export default function ReelsIcon({ filled = false, ...props }) {
  return <Play {...props} fill={filled ? 'currentColor' : 'none'} data-reels-icon={filled ? 'filled' : 'outline'} />;
}
