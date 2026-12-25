// Account settings saved in profiles.privacy_settings, with the value each one has until changed.
// Settings and privacy, the profile screen and the server-side rules all read the same keys.
export const DEFAULT_PRIVACY_SETTINGS = Object.freeze({
  account_suggestions: true,
  show_activity_status: true,
  read_receipts: true,
  typing_indicator: true,
  hide_like_counts: false,
  allow_remix: true,
  allow_story_sharing: true,
  allow_downloads: true,
  // everyone | verified | companions | people_you_follow | no_one
  who_can_message: 'everyone',
  who_can_call: 'everyone',
  limit_interactions: false,
  limit_interactions_until: null,
  activity_feed: true,
  feed_topics: [],
  daily_usage_reminder: 'off',
  notifications: Object.freeze({
    paused: false,
    likes: true,
    comments: true,
    new_followers: true,
    mentions: true,
    new_reels: true,
    direct_messages: true,
    trip_requests: true,
    journey_updates: true,
    // Filters for likes, comments, mentions, follows and story likes. Trip requests always come through.
    only_verified: false,
    only_following: false
  }),
  // What a new trip starts with in Create trip.
  trip_defaults: Object.freeze({ gender_preference: 'Anyone', verified_only: false, trusted_only: false }),
  trips_private: false,
  trip_requests_from: 'everyone',
  tagging: 'everyone',
  manual_tag_approval: false,
  who_can_comment: 'everyone',
  hide_story_from: []
});

/** The saved settings over the defaults, with nested groups merged too. */
export function privacySettingsOf(profile) {
  const saved = profile?.privacy_settings || {};
  return {
    ...DEFAULT_PRIVACY_SETTINGS,
    ...saved,
    notifications: { ...DEFAULT_PRIVACY_SETTINGS.notifications, ...(saved.notifications || {}) },
    trip_defaults: { ...DEFAULT_PRIVACY_SETTINGS.trip_defaults, ...(saved.trip_defaults || {}) }
  };
}

// The app shows its own Terms of Service and Privacy Policy (src/legal); these web addresses are
// only for the optional "View on caspianpal.me" link at the end of each reader.
export const WEBSITE_URL = 'https://caspianpal.me';
export const PRIVACY_POLICY_URL = 'https://caspianpal.me/privacy.html';
// No separate terms page is hosted yet, so the Terms reader links to the website. Swap this URL once
// a dedicated terms page is live.
export const TERMS_OF_SERVICE_URL = WEBSITE_URL;
