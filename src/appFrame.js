// Full-screen overlays that must sit exactly over the app's phone frame: the whole screen on a
// phone, and on a wider screen the 430 px frame that App.jsx centres in the window (same width,
// height and corners as its shell: `sm:max-w-[430px] sm:h-[min(860px,calc(100dvh-2rem))]
// sm:rounded-[32px]` inside `sm:p-4`). Keep the two in step.
//
// The sm: translate makes this element the containing block for fixed children, so sheets inside
// it stay inside the frame too.
export const APP_FRAME = 'fixed inset-0 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-[min(860px,calc(100dvh-2rem))] sm:w-[430px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:overflow-hidden sm:rounded-[32px]';
