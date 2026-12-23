// send-push: Android push notifications through Firebase Cloud Messaging (HTTP v1) for new
// messages in direct messages, group chats and travel communities, and for Reel activity.
//
// The database calls it after each new message (caspian_dispatch_push in
// supabase/migrations/20261231050000_push_notifications.sql) with { "table": ..., "id": ... } and
// the x-push-secret header. A Database Webhook body ({ type: 'INSERT', table, record }) works too.
// New Reel notifications come as { "table": "notifications", "ids": [...] } (caspian_dispatch_activity_push
// in supabase/migrations/20261231090000_reels_phase3.sql).
// The function then:
//   1. asks caspian_push_targets (messages) or caspian_push_activity_targets (notifications) who
//      to tell (they skip the sender, blocks, mutes, paused notifications, turned-off kinds and
//      phones where the chat is muted, and build the title and text);
//   2. sends one FCM message per phone, tagged with the chat or the notification so a newer one
//      replaces the older and the app can clear it when it is opened;
//   3. reports back: tokens FCM no longer knows are deleted, and phones it reached are marked.
//
// Secrets (supabase secrets set ...):
//   FIREBASE_SERVICE_ACCOUNT_JSON  the Firebase service account key file, as one JSON string
//   PUSH_WEBHOOK_SECRET            the same value as the Vault secret send_push_secret
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy with --no-verify-jwt: the database authenticates with PUSH_WEBHOOK_SECRET instead.

type ServiceAccount = { project_id: string; client_email: string; private_key: string; token_uri?: string };
type Target = {
  token: string;
  user_id: string;
  chat_key?: string;
  tag?: string;
  title: string;
  body: string;
  channel: string;
  data?: Record<string, unknown>;
};
type Outcome = 'sent' | 'dead' | 'failed';

const TABLES = new Set(['direct_messages', 'group_messages', 'travel_community_messages', 'notifications']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const CONCURRENCY = 10;
const MAX_TARGETS = 2000;
const MAX_NOTIFICATION_IDS = 500;
const ACCENT = '#2563EB';

const encoder = new TextEncoder();

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' }
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function base64url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? encoder.encode(input) : input;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Compares secrets without stopping at the first difference.
function sameSecret(given: string, expected: string): boolean {
  if (!given || !expected || given.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < given.length; index += 1) difference |= given.charCodeAt(index) ^ expected.charCodeAt(index);
  return difference === 0;
}

let account: ServiceAccount | null = null;
function serviceAccount(): ServiceAccount {
  if (!account) {
    let parsed: Partial<ServiceAccount> = {};
    try {
      parsed = JSON.parse(Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON') || '');
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing or is not JSON.');
    }
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON needs project_id, client_email and private_key.');
    }
    account = parsed as ServiceAccount;
  }
  return account;
}

// A Google OAuth access token for FCM, from a JWT signed with the service account's key. Kept
// until a minute before it expires.
let googleToken: { value: string; expiresAt: number } | null = null;
async function accessToken(): Promise<string> {
  if (googleToken && googleToken.expiresAt - 60_000 > Date.now()) return googleToken.value;
  const sa = serviceAccount();
  const audience = sa.token_uri || GOOGLE_TOKEN_URL;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(JSON.stringify({
    iss: sa.client_email,
    scope: FCM_SCOPE,
    aud: audience,
    iat: now,
    exp: now + 3600
  }))}`;
  const pem = sa.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned)));
  const response = await fetch(audience, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${base64url(signature)}` })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.access_token !== 'string') {
    throw new Error(`Google sign-in for FCM failed (${response.status}): ${result.error_description || result.error || 'no access token'}`);
  }
  googleToken = { value: result.access_token, expiresAt: Date.now() + (Number(result.expires_in) || 3600) * 1000 };
  return googleToken.value;
}

// PostgREST with the service role. Supabase still provides the legacy JWT key; a new-style secret
// key (sb_secret_...) goes in the apikey header only.
async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const url = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!url || !key) throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set.');
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.split('.').length === 3) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(args) });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${name} failed (${response.status}): ${body?.message || text}`);
  return body;
}

// FCM says this token will never work again: the app was uninstalled, its data cleared, the token
// expired or it belongs to another Firebase project.
function tokenIsDead(status: number, body: { error?: { message?: string; details?: { errorCode?: string }[] } }): boolean {
  const codes = (body?.error?.details || []).map((detail) => detail?.errorCode).filter(Boolean);
  if (codes.includes('UNREGISTERED') || codes.includes('SENDER_ID_MISMATCH')) return true;
  if (status === 404) return true;
  return status === 400 && /registration token/i.test(body?.error?.message || '');
}

// FCM data values must be strings. A chat push carries the chat; a notification push carries
// what the app needs to open it.
function pushData(target: Target, messageId: string): Record<string, string> {
  if (!target.data) return { kind: 'chat', chatKey: target.chat_key || '', messageId };
  return Object.fromEntries(Object.entries(target.data).map(([key, value]) => [key, value == null ? '' : String(value)]));
}

async function sendOne(target: Target, messageId: string, attempt = 0): Promise<Outcome> {
  const { project_id: projectId } = serviceAccount();
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token: target.token,
        notification: { title: target.title, body: target.body },
        android: {
          priority: 'HIGH',
          notification: {
            channel_id: target.channel,
            icon: 'ic_stat_message',
            color: ACCENT,
            // One notification per chat (or per activity notice): a newer message replaces it,
            // and opening the chat clears it.
            tag: target.tag || target.chat_key
          }
        },
        // The same fields the app's own alerts carry, so a tap opens the chat or the Reel.
        data: pushData(target, messageId)
      }
    })
  });
  if (response.ok) {
    await response.body?.cancel();
    return 'sent';
  }
  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && attempt === 0) {
    googleToken = null;
    return sendOne(target, messageId, attempt + 1);
  }
  if ((response.status === 429 || response.status >= 500) && attempt === 0) {
    await sleep(600);
    return sendOne(target, messageId, attempt + 1);
  }
  if (tokenIsDead(response.status, body)) return 'dead';
  console.warn(`FCM refused a push (${response.status}): ${body?.error?.status || ''} ${body?.error?.message || ''}`);
  return 'failed';
}

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });
  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET') || '';
  if (!secret) return json(500, { error: 'PUSH_WEBHOOK_SECRET is not set.' });
  if (!sameSecret(request.headers.get('x-push-secret') || '', secret)) return json(401, { error: 'Not allowed.' });

  let payload: { table?: string; id?: string; ids?: unknown; type?: string; record?: { id?: string } } = {};
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: 'Expected a JSON body.' });
  }
  if (payload.type && payload.type !== 'INSERT') return json(200, { skipped: 'Only new messages are pushed.' });
  const table = String(payload.table || '');
  const id = String(payload.id || payload.record?.id || '');
  const notificationIds = table === 'notifications'
    ? [...new Set((Array.isArray(payload.ids) ? payload.ids : [id]).map(String).filter((value) => UUID.test(value)))].slice(0, MAX_NOTIFICATION_IDS)
    : [];
  if (!TABLES.has(table)) return json(400, { error: 'Expected { table, id } of a new message.' });
  if (table === 'notifications' && !notificationIds.length) return json(400, { error: 'Expected { table, ids } of new notifications.' });
  if (table !== 'notifications' && !UUID.test(id)) return json(400, { error: 'Expected { table, id } of a new message.' });

  try {
    const found = table === 'notifications'
      ? await rpc('caspian_push_activity_targets', { p_ids: notificationIds })
      : await rpc('caspian_push_targets', { p_table: table, p_id: id });
    const targets = ((found as Target[]) || []).slice(0, MAX_TARGETS);
    if (!targets.length) return json(200, { sent: 0, pruned: 0, failed: 0 });
    // One Google sign-in up front, shared by every send below.
    await accessToken();

    const outcomes = new Map<string, Outcome>();
    let next = 0;
    const worker = async () => {
      while (next < targets.length) {
        const target = targets[next];
        next += 1;
        try {
          outcomes.set(target.token, await sendOne(target, id));
        } catch (error) {
          console.warn('Push could not be sent:', error instanceof Error ? error.message : error);
          outcomes.set(target.token, 'failed');
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));

    const sent = [...outcomes].filter(([, outcome]) => outcome === 'sent').map(([token]) => token);
    const dead = [...outcomes].filter(([, outcome]) => outcome === 'dead').map(([token]) => token);
    const failed = outcomes.size - sent.length - dead.length;
    if (sent.length || dead.length) await rpc('caspian_push_report', { p_sent: sent, p_invalid: dead });
    return json(200, { sent: sent.length, pruned: dead.length, failed });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('send-push failed:', message);
    return json(500, { error: message });
  }
});
