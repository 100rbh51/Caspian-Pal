import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const allowedOrigins = new Set([
  Deno.env.get('CASPIAN_APP_ORIGIN') || 'https://caspianpal.me',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
]);

const corsHeadersFor = (origin: string): Record<string, string> => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin'
});

const jsonResponse = (status: number, body: Record<string, string>, headers: Record<string, string>) => new Response(
  JSON.stringify(body),
  { status, headers: { ...headers, 'Content-Type': 'application/json' } }
);

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('Origin') || 'https://caspianpal.me';
  const corsHeaders = corsHeadersFor(allowedOrigins.has(origin) ? origin : 'https://caspianpal.me');
  if (request.headers.has('Origin') && !allowedOrigins.has(origin)) {
    return jsonResponse(403, { error: 'This origin is not allowed.' }, corsHeaders);
  }
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, corsHeaders);

  const authorization = request.headers.get('Authorization') || '';
  const token = authorization.replace(/^Bearer\s+/i, '');
  if (!token || token === authorization) return jsonResponse(401, { error: 'A valid session is required.' }, corsHeaders);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(500, { error: 'Account deletion is not configured on the server.' }, corsHeaders);
  }

  let payload: { confirmation?: string };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, { error: 'A valid confirmation payload is required.' }, corsHeaders);
  }
  if (payload.confirmation !== 'DELETE') {
    return jsonResponse(400, { error: 'Account deletion was not confirmed.' }, corsHeaders);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);
  if (authError || !user) return jsonResponse(401, { error: 'The current session is invalid or expired.' }, corsHeaders);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const { data: buckets, error: bucketsError } = await adminClient.storage.listBuckets();
  if (bucketsError) return jsonResponse(500, { error: 'Could not prepare account data deletion.' }, corsHeaders);

  const removeUserFiles = async (bucketName: string, prefix: string, depth = 0): Promise<void> => {
    if (depth > 8) throw new Error('Storage folder nesting exceeded the supported depth.');
    const entries: { id: string | null; name: string }[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await adminClient.storage.from(bucketName)
        .list(prefix, { limit: 1000, offset });
      if (error) throw error;
      entries.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const files = entries.filter((entry) => entry.id).map((entry) => `${prefix}/${entry.name}`);
    const folders = entries.filter((entry) => !entry.id);
    if (files.length) {
      const { error } = await adminClient.storage.from(bucketName).remove(files);
      if (error) throw error;
    }
    for (const folder of folders) {
      await removeUserFiles(bucketName, `${prefix}/${folder.name}`, depth + 1);
    }
  };

  try {
    for (const bucket of buckets || []) await removeUserFiles(bucket.name, user.id);
  } catch {
    return jsonResponse(500, { error: 'Could not remove all account media. The account was not deleted; try again or contact support.' }, corsHeaders);
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id);
  if (deleteError) return jsonResponse(500, { error: 'Could not delete the account. Please try again or contact support.' }, corsHeaders);

  return jsonResponse(200, { message: 'Account deleted.' }, corsHeaders);
});
