import { useCallback, useEffect, useRef, type Dispatch } from 'react';
import type { PrototypeAction } from '../types/domain';

export function usePartnerProfileRefresh(dispatch: Dispatch<PrototypeAction>) {
  const subscribed = useRef(false);
  useEffect(() => {
    const unsubscribe = window.asteriumAgents?.onPartnerProfilesChanged?.(profiles => {
      dispatch({ type: 'hydratePartnerProfiles', profiles });
    });
    subscribed.current = Boolean(unsubscribe);
    return () => { subscribed.current = false; unsubscribe?.(); };
  }, [dispatch]);

  return useCallback(async () => {
    const profiles = await window.asteriumAgents?.refreshPartnerProfiles?.();
    // The desktop refresh already broadcasts this snapshot. Only older/test
    // bridges without that subscription need the response applied directly.
    if (profiles && !subscribed.current) dispatch({ type: 'hydratePartnerProfiles', profiles });
    return profiles;
  }, [dispatch]);
}
