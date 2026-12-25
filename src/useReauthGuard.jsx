// The hook side of ReauthGuardSheet: ask for "Verify it's you" only when this phone hasn't recently.
import React, { useCallback, useState } from 'react';
import ReauthGuardSheet from './ReauthGuardSheet';
import { recentlyVerified } from './reauth';

/**
 * guard(purpose, action, { force }): runs action at once if this phone verified in the last few
 * minutes (unless force), otherwise after "Verify it's you". Render `sheet` once where it's used.
 */
export default function useReauthGuard({ supabase, authUser }) {
  const [request, setRequest] = useState(null);
  const guard = useCallback(async (purpose, action, { force = false } = {}) => {
    const { data } = await supabase.auth.getSession();
    if (!force && recentlyVerified(data?.session)) return action();
    setRequest({ purpose, action, key: Date.now() });
    return undefined;
  }, [supabase]);
  const sheet = request ? (
    <ReauthGuardSheet
      key={request.key}
      supabase={supabase}
      authUser={authUser}
      purpose={request.purpose}
      onClose={() => setRequest(null)}
      onVerified={() => {
        const { action } = request;
        setRequest(null);
        void action();
      }}
    />
  ) : null;
  return [guard, sheet];
}
