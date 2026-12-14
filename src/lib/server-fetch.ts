/** Bound upstream waits without retrying writes whose result may be uncertain. */
export function boundedFetch(fetcher: typeof fetch = fetch, timeoutMs = 15_000): typeof fetch {
  return (input, init) => {
    const supplied = init?.signal || (input instanceof Request ? input.signal : undefined);
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = supplied ? AbortSignal.any([supplied, timeout]) : timeout;
    return fetcher(input, { ...init, signal });
  };
}

export const serverFetch = boundedFetch();
