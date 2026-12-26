import { Capacitor } from '@capacitor/core';

// On the web from 768 px wide, App.jsx shows the app inside a phone preview drawn at 90%. Phones,
// narrow windows and the Android app (tablets included) are always edge to edge.
export const DEVICE_FRAME = !Capacitor.isNativePlatform();

// Full-screen overlays that must sit exactly over the app's screen: the whole window on a phone or
// in the Android app, and in the web preview the screen inside the phone's bezel. The preview's
// size and the matching .cp-frame-overlay box are both set in index.css (the data-device-frame
// block), so they stay in step there.
//
// .cp-frame-overlay is centred with a transform, which also makes it the containing block for fixed
// children, so sheets inside it stay inside the screen too.
export const APP_FRAME = DEVICE_FRAME ? 'fixed inset-0 cp-frame-overlay' : 'fixed inset-0';
