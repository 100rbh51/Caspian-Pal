// Story replies and reactions are direct messages to the story's owner, in your chat with them.
// The body always reads well on its own (phone notifications, older app versions), and the
// message can point at the story it answers (story_id and story_kind, 20261231140000). The
// database keeps that link only for a story you may see; otherwise the message is plain text.

export const STORY_REPLY_PREFIX = 'Replied to your story: ';
export const STORY_REACTIONS = ['🔥', '😍', '✈️', '🙌'];

export const storyReplyBody = (text) => `${STORY_REPLY_PREFIX}${text}`;
export const storyReactionBody = (emoji) => `Reacted ${emoji} to your story`;

const REACTION_BODY = /^Reacted (.+) to your story$/u;

/**
 * What a message says about a story, or null for an ordinary message:
 * { kind: 'reply' | 'reaction', text (the reply, or the emoji), storyId }.
 * Replies sent before the link existed are recognised by their opening words.
 */
export function storyMessageOf(message) {
  // Only direct messages answer stories; group and community chats never do.
  if (!message || message.group_id || message.community_id) return null;
  if ((message.message_type && message.message_type !== 'text') || message.media_url || message.shared_post_id) return null;
  const body = String(message.body || '');
  const storyId = message.story_id || '';
  if (message.story_kind === 'reaction') {
    const match = REACTION_BODY.exec(body);
    return { kind: 'reaction', text: match ? match[1] : body, storyId };
  }
  if (body.startsWith(STORY_REPLY_PREFIX)) {
    return { kind: 'reply', text: body.slice(STORY_REPLY_PREFIX.length), storyId };
  }
  if (message.story_kind === 'reply') return { kind: 'reply', text: body, storyId };
  return null;
}

/** The line above a story reply in a chat, from the reader's side. */
export const storyHeaderLabel = (kind, mine) => {
  if (kind === 'reaction') return mine ? 'You reacted to their story' : 'Reacted to your story';
  return mine ? 'You replied to their story' : 'Replied to your story';
};

/** One line for the chat list, from the reader's side, or '' for an ordinary message. */
export function storyPreview(message, mine) {
  const story = storyMessageOf(message);
  if (!story) return '';
  if (story.kind === 'reaction') return mine ? `You reacted ${story.text} to their story` : `Reacted ${story.text} to your story`;
  return mine ? `You replied to their story: ${story.text}` : `Replied to your story: ${story.text}`;
}

/** One neutral line for reply quotes and pins. */
export function storySnippet(message) {
  const story = storyMessageOf(message);
  if (!story) return '';
  return story.kind === 'reaction' ? `Story reaction ${story.text}` : `Story reply: ${story.text}`;
}
