import { Capacitor } from '@capacitor/core';

// On the web from 768 px wide, App.jsx shows the app inside a 412 px Android phone preview. Phones,
// narrow windows and the Android app (tablets included) are always edge to edge.
export const DEVICE_FRAME = !Capacitor.isNativePlatform();

// Full-screen overlays that must sit exactly over the app's screen: the whole window on a phone or
// in the Android app, and in the web preview the screen inside the phone's 1.5 px bezel. App.jsx's
// shell is `md:w-[415px] md:h-[calc(100dvh-48px)] md:max-h-[860px] md:rounded-[38px]`, centred,
// so its screen is 412 px by min(100dvh - 48px, 860px) - 3px with 36.5px corners. Keep the two in step.
//
// The md: translate makes this element the containing block for fixed children, so sheets inside
// it stay inside the frame too.
export const APP_FRAME = DEVICE_FRAME
  ? 'fixed inset-0 md:inset-auto md:left-1/2 md:top-1/2 md:h-[calc(min(100dvh-48px,860px)-3px)] md:w-[412px] md:-translate-x-1/2 md:-translate-y-1/2 md:overflow-hidden md:rounded-[36.5px]'
  : 'fixed inset-0';
