// Product switches for the v1 launch scope. Flip a flag to bring a feature back.
export const FEATURES = Object.freeze({
  // Audio/video calling (WebRTC in MessagesSection) is planned for Phase 2.
  // While off, call buttons are hidden and incoming call signals are ignored.
  calls: false,
  // Creator earnings (Coins, Creator studio in the menu and profile, payouts). Off until there is a
  // real audience; build with VITE_ENABLE_CREATOR_MONETIZATION=true to bring them back.
  creatorMonetization: import.meta.env?.VITE_ENABLE_CREATOR_MONETIZATION === 'true',
  // Communities (the Messages tab's Community side and the Home Communities list). Off, trip chats
  // are the group space. VITE_ENABLE_COMMUNITIES=true brings them back.
  communities: import.meta.env?.VITE_ENABLE_COMMUNITIES === 'true',
  // Polls and quote reposts on Home. VITE_ENABLE_POLLS_QUOTES=true brings them back.
  postExtras: import.meta.env?.VITE_ENABLE_POLLS_QUOTES === 'true'
});
