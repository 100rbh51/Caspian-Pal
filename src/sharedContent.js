// What was shared in a chat, for the Media, Trips & posts and Files & links tabs of chat info:
// photos and videos (not view-once ones), trip cards and shared posts, documents and web links.
// Reads the chat's most recent messages (the same rows the chat itself may read) and sorts them.
import { fileOf, isMissingColumnError, richKind, safeWebUrl, tripOf } from './richMessages';

export const SHARED_SCAN_LIMIT = 400;
const LINK = /\bhttps?:\/\/[^\s<>"'`]+/gi;
// Punctuation that ends a sentence rather than a link.
const TRAILING = /[).,;:!?\]}]+$/;

const SOURCES = {
  dm: {
    table: 'direct_messages',
    rich: 'id,sender_id,body,media_url,media_type,message_type,metadata,shared_post_id,is_view_once,created_at',
    base: 'id,sender_id,body,media_url,media_type,shared_post_id,is_view_once,created_at'
  },
  group: {
    table: 'group_messages',
    rich: 'id,sender_id,body,media_url,media_type,message_type,metadata,created_at',
    base: 'id,sender_id,body,media_url,media_type,message_type,created_at'
  },
  community: {
    table: 'travel_community_messages',
    rich: 'id,user_id,sender_name,body,media_url,media_type,message_type,metadata,created_at',
    base: 'id,user_id,sender_name,body,created_at'
  }
};

/**
 * The newest messages of a chat, newest first: `{ rows, error }`. `chat` is `{ kind: 'dm', userId,
 * otherId }`, `{ kind: 'group', id }` or `{ kind: 'community', id }`. Without the rich-message
 * columns (an older database) it reads the basic ones.
 */
export async function loadSharedMessages(supabase, chat) {
  const source = SOURCES[chat?.kind];
  if (!supabase || !source) return { rows: [], error: null };
  const run = (columns) => {
    let query = supabase.from(source.table).select(columns);
    if (chat.kind === 'dm') {
      query = query.or(`and(sender_id.eq.${chat.userId},recipient_id.eq.${chat.otherId}),and(sender_id.eq.${chat.otherId},recipient_id.eq.${chat.userId})`);
    } else {
      query = query.eq(chat.kind === 'group' ? 'group_id' : 'community_id', chat.id);
    }
    return query.order('created_at', { ascending: false }).limit(SHARED_SCAN_LIMIT);
  };
  let result = await run(source.rich);
  if (isMissingColumnError(result.error)) result = await run(source.base);
  return { rows: result.data || [], error: result.error || null };
}

const linksIn = (text) => [...new Set((String(text || '').match(LINK) || []).map((link) => link.replace(TRAILING, '')))]
  .map(safeWebUrl)
  .filter(Boolean);

const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};

/**
 * Sorts rows (newest first) into `{ media, trips, files }`, skipping hidden ones (`isHidden(row)`):
 *   media  `{ id, url, type: 'image' | 'video', created_at }`
 *   trips  `{ id, kind: 'trip', trip, created_at }` or `{ id, kind: 'post', postId, created_at }`
 *   files  `{ id, kind: 'file', file, created_at }` or `{ id, kind: 'link', url, host, created_at }`
 */
export function sortSharedContent(rows, isHidden = () => false) {
  const media = [];
  const trips = [];
  const files = [];
  for (const row of rows || []) {
    if (!row?.id || isHidden(row)) continue;
    const kind = richKind(row);
    const at = row.created_at;
    if ((kind === 'image' || kind === 'video') && !row.is_view_once) {
      const url = safeWebUrl(row.media_url);
      if (url) media.push({ id: row.id, url, type: kind, created_at: at });
    }
    if (kind === 'trip') trips.push({ id: row.id, kind: 'trip', trip: tripOf(row), created_at: at });
    if (row.shared_post_id) trips.push({ id: row.id, kind: 'post', postId: row.shared_post_id, created_at: at });
    if (kind === 'file') files.push({ id: row.id, kind: 'file', file: fileOf(row), created_at: at });
    // Links people typed (a location's map link and a poll's text are not "shared links").
    if (!['location', 'poll', 'trip'].includes(kind)) {
      linksIn(row.body).forEach((url, index) => files.push({ id: `${row.id}#${index}`, messageId: row.id, kind: 'link', url, host: hostOf(url), created_at: at }));
    }
  }
  return { media, trips, files };
}

/** "12 Dec" this year, "12 Dec 2025" before. */
export function sharedDate(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('en-IN', sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "2.4 MB", "830 KB". */
export function fileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
