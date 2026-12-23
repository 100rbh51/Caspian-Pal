// Pinned messages, shared by everyone in a chat (up to 3; see 20261231060000_pro_chat_settings.sql):
// public.chat_pins, read under its select rule, changed only through caspian_set_message_pin, and
// live over Realtime. Until that update runs, the chat keeps its pins on this device instead.
import { useCallback, useEffect, useRef, useState } from 'react';

export const PIN_LIMIT = 3;
const PIN_REFRESH_MS = 20000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The shared key of an app chat key: `user:<id>` (a DM, seen from `userId`) becomes
 * `dm:<lower id>:<higher id>`; `group:<id>` and `community:<id>` stay. '' for anything else.
 */
export function sharedPinKey(userId, chatKey) {
  const [kind, id = ''] = String(chatKey || '').split(':');
  if (!UUID.test(id)) return '';
  if (kind === 'group' || kind === 'community') return `${kind}:${id.toLowerCase()}`;
  if (kind !== 'user' || !UUID.test(userId || '') || id.toLowerCase() === userId.toLowerCase()) return '';
  const [lower, higher] = [userId.toLowerCase(), id.toLowerCase()].sort();
  return `dm:${lower}:${higher}`;
}

// The table or function isn't there yet (the update hasn't run): use this device's pins.
const notReady = (error) => {
  if (!error) return false;
  const text = `${error.code || ''} ${error.message || ''} ${error.details || ''}`;
  return ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(error.code)
    || /chat_pins|caspian_set_message_pin|schema cache|does not exist/i.test(text);
};

const oldestFirst = (rows) => [...rows]
  .sort((first, second) => String(first.pinned_at).localeCompare(String(second.pinned_at)))
  .map((row) => row.message_id);

/**
 * The open chat's pins: `{ mode, ids, setPin }`. `mode` is 'loading', 'shared' (everyone in the
 * chat sees them) or 'local' (this device only, before the update). `ids` are oldest first, newest
 * last, so the banner shows the newest. `setPin(messageId, on)` resolves to `{ error }`; in 'local'
 * mode it returns `{ local: true }` and the caller keeps the pin on the device as before.
 */
export function useChatPins(supabase, userId, chatKey) {
  const key = sharedPinKey(userId, chatKey);
  const [state, setState] = useState({ key: '', mode: 'loading', ids: [] });
  const keyRef = useRef(key);
  useEffect(() => { keyRef.current = key; });

  const load = useCallback(async () => {
    if (!supabase || !key) return;
    const { data, error } = await supabase.from('chat_pins').select('message_id,pinned_at').eq('chat_key', key)
      .order('pinned_at', { ascending: false }).limit(PIN_LIMIT);
    if (keyRef.current !== key) return;
    if (error) {
      if (notReady(error)) setState({ key, mode: 'local', ids: [] });
      else {
        console.warn('Pinned messages could not load (will retry):', error.message || error);
        setState((current) => (current.key === key ? current : { key, mode: 'loading', ids: [] }));
      }
      return;
    }
    const ids = oldestFirst(data || []);
    setState((current) => (
      current.key === key && current.mode === 'shared' && current.ids.join() === ids.join() ? current : { key, mode: 'shared', ids }
    ));
  }, [key, supabase]);

  useEffect(() => {
    if (!supabase || !key) return undefined;
    // oxlint-disable-next-line react/set-state-in-effect -- opening a chat loads its pins.
    void load();
    // Every pin or unpin in this chat, from anyone in it.
    const channel = supabase.channel(`chat-pins-${key}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_pins', filter: `chat_key=eq.${key}` }, () => { void load(); })
      .subscribe((status) => { if (status === 'SUBSCRIBED') void load(); });
    // A safety net in case live updates are blocked.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, PIN_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [key, load, supabase]);

  const setPin = useCallback(async (messageId, on) => {
    if (!supabase || !key) return { local: true };
    if (state.key === key && state.mode === 'local') return { local: true };
    // Shown at once; the server's answer (or a reload) settles it.
    setState((current) => {
      if (current.key !== key) return current;
      const rest = current.ids.filter((id) => id !== messageId);
      return { ...current, ids: on ? [...rest, messageId].slice(-PIN_LIMIT) : rest };
    });
    const { data, error } = await supabase.rpc('caspian_set_message_pin', { p_chat_key: key, p_message_id: messageId, p_pinned: Boolean(on) });
    if (error) {
      if (notReady(error)) {
        setState({ key, mode: 'local', ids: [] });
        return { local: true };
      }
      void load();
      return { error };
    }
    if (Array.isArray(data) && keyRef.current === key) setState({ key, mode: 'shared', ids: oldestFirst(data) });
    return {};
  }, [key, load, state.key, state.mode, supabase]);

  const current = state.key === key ? state : { key, mode: key ? 'loading' : 'local', ids: [] };
  return { mode: current.mode, ids: current.ids, setPin };
}
