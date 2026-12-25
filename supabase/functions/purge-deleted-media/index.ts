// Finishes permanent account deletion: removes the uploaded files of accounts that
// purge_expired_deleted_accounts() has already deleted (45 days after the request).
//
// The database can delete an account's rows but not its files in Storage, so the purge leaves a
// row in account_purge_log with purged_at set and media_removed_at empty. This function first runs
// the purge itself, then clears each such account's files from every bucket (each bucket keeps a
// member's files under a folder named with their user id) and marks the row done.
//
// Server to server only. The nightly database job (caspian_run_media_purge, 03:27 UTC) sends the
// x-purge-secret header, which must equal PURGE_WEBHOOK_SECRET (the same value as the Vault secret
// purge_media_secret). An admin running it by hand can send the service role key as the bearer
// token instead. Nothing here is reachable with a member's session.
//
// Deploy with --no-verify-jwt: the secret above is the check, not a session token.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const BATCH = 25;
const MAX_ATTEMPTS = 10;

const json = (status: number, body: Record<string, unknown>) => new Response(
  JSON.stringify(body),
  { status, headers: { 'Content-Type': 'application/json' } }
);

// Compares two strings in time that does not depend on where they differ.
const sameSecret = (a: string, b: string): boolean => {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
};

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return json(500, { error: 'Not configured.' });

  const webhookSecret = Deno.env.get('PURGE_WEBHOOK_SECRET') || '';
  const sentSecret = request.headers.get('x-purge-secret') || '';
  const authorization = request.headers.get('Authorization') || '';
  const token = authorization.replace(/^Bearer\s+/i, '');
  const byWebhook = Boolean(webhookSecret && sentSecret && sameSecret(sentSecret, webhookSecret));
  const byServiceKey = Boolean(token && token !== authorization && sameSecret(token, serviceRoleKey));
  if (!byWebhook && !byServiceKey) return json(401, { error: 'Not allowed.' });

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });

  // Accounts past their 45 days go first; the scheduled database job does the same every night.
  const { data: purged, error: purgeError } = await admin.rpc('purge_expired_deleted_accounts');
  if (purgeError) return json(500, { error: 'The account purge failed.', detail: purgeError.message });

  const { data: pending, error: pendingError } = await admin.from('account_purge_log')
    .select('user_id, attempts')
    .not('purged_at', 'is', null)
    .is('media_removed_at', null)
    .lt('attempts', MAX_ATTEMPTS)
    .order('purged_at', { ascending: true })
    .limit(BATCH);
  if (pendingError) return json(500, { error: 'Could not read the purge log.', detail: pendingError.message });
  if (!pending?.length) return json(200, { accounts_purged: purged ?? 0, media_cleared: 0, failed: 0 });

  const { data: buckets, error: bucketsError } = await admin.storage.listBuckets();
  if (bucketsError) return json(500, { error: 'Could not list storage buckets.', detail: bucketsError.message });

  const removeFolder = async (bucket: string, prefix: string, depth = 0): Promise<number> => {
    if (depth > 8) throw new Error('Folders are nested too deeply.');
    const entries: { id: string | null; name: string }[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset });
      if (error) throw error;
      entries.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const files = entries.filter((entry) => entry.id).map((entry) => `${prefix}/${entry.name}`);
    let removed = 0;
    for (let start = 0; start < files.length; start += 1000) {
      const chunk = files.slice(start, start + 1000);
      const { error } = await admin.storage.from(bucket).remove(chunk);
      if (error) throw error;
      removed += chunk.length;
    }
    for (const folder of entries.filter((entry) => !entry.id)) {
      removed += await removeFolder(bucket, `${prefix}/${folder.name}`, depth + 1);
    }
    return removed;
  };

  let cleared = 0;
  let failed = 0;
  let files = 0;
  for (const row of pending) {
    const userId = String(row.user_id || '');
    // Only a real user id is ever used as a folder name.
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) continue;
    try {
      for (const bucket of buckets || []) files += await removeFolder(bucket.name, userId);
      const { error } = await admin.from('account_purge_log')
        .update({ media_removed_at: new Date().toISOString(), last_error: null })
        .eq('user_id', userId);
      if (error) throw error;
      cleared += 1;
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      await admin.from('account_purge_log')
        .update({ attempts: (Number(row.attempts) || 0) + 1, last_error: `media: ${message}`.slice(0, 500) })
        .eq('user_id', userId);
    }
  }

  return json(200, { accounts_purged: purged ?? 0, media_cleared: cleared, files_removed: files, failed });
});
