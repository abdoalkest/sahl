import { useCallback, useEffect, useState } from 'react';
import type { PublicHome } from '@sahl/shared';
import { api, ApiRequestError } from '../../lib/api';

type State =
  | { status: 'loading' }
  | { status: 'ready'; data: PublicHome }
  | { status: 'error'; error: ApiRequestError };

/**
 * Loads the public home payload once. There is no cached fallback: a failed
 * request stays a failure so the page can say so instead of showing something
 * that looks like data.
 */
export function usePublicHome(): { state: State; reload: () => void } {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });

    api
      .publicHome()
      .then((data) => {
        if (!cancelled) setState({ status: 'ready', data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: 'error',
          error:
            error instanceof ApiRequestError
              ? error
              : new ApiRequestError('NETWORK', 'Unexpected client error.'),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  return { state, reload };
}
