// Data for Settings pages that list people.
import { useCallback, useEffect, useState } from 'react';
import { useSettings } from './settingsContext';

export const PEOPLE_COLUMNS = 'id,username,full_name,avatar_url,is_verified';

/** Profiles for a list of ids, in that order. */
export function usePeople(ids) {
  const { supabase } = useSettings();
  const key = ids.join(',');
  const [state, setState] = useState({ key: '', rows: [], status: 'loading' });
  useEffect(() => {
    let active = true;
    const wanted = key ? key.split(',') : [];
    if (!wanted.length) {
      const timer = window.setTimeout(() => { if (active) setState({ key, rows: [], status: 'ready' }); }, 0);
      return () => { active = false; window.clearTimeout(timer); };
    }
    void supabase.from('profiles').select(PEOPLE_COLUMNS).in('id', wanted).then(({ data, error }) => {
      if (!active) return;
      const byId = new Map((data || []).map((row) => [row.id, row]));
      setState({ key, rows: wanted.map((id) => byId.get(id) || { id, username: '', full_name: 'Account unavailable' }), status: error ? 'error' : 'ready' });
    });
    return () => { active = false; };
  }, [key, supabase]);
  // Rows for an older id list are kept while the new ones load, minus anyone removed since.
  const rows = state.key === key ? state.rows : state.rows.filter((row) => ids.includes(row.id));
  return { rows, status: state.key === key ? state.status : state.rows.length ? 'ready' : 'loading' };
}

/** People who follow you, for Close Friends and story visibility. */
export function useFollowers() {
  const { supabase, userId } = useSettings();
  const [state, setState] = useState({ rows: [], status: 'loading' });
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('follows').select('follower_id')
      .eq('following_id', userId).eq('status', 'accepted').limit(1000);
    if (error) { setState({ rows: [], status: 'error' }); return; }
    const ids = (data || []).map((row) => row.follower_id);
    if (!ids.length) { setState({ rows: [], status: 'ready' }); return; }
    const { data: people, error: peopleError } = await supabase.from('profiles').select(PEOPLE_COLUMNS).in('id', ids);
    setState({ rows: people || [], status: peopleError ? 'error' : 'ready' });
  }, [supabase, userId]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  return { ...state, reload: load };
}
