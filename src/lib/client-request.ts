'use client';

import { useEffect, useRef, useState, useTransition } from 'react';

export class ClientRequestError extends Error {
  constructor(public kind: 'timeout' | 'network' | 'invalid-response') {
    super(kind === 'timeout' ? 'The request took too long.' : 'The response could not be confirmed.');
    this.name = 'ClientRequestError';
  }
}

/** A deadline does not retry a mutation or imply that the server rolled it back. */
export async function withDeadline<T>(work: Promise<T>, timeoutMs: number, abort?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      abort?.();
      reject(new ClientRequestError('timeout'));
    }, timeoutMs);
  });
  try { return await Promise.race([work, deadline]); }
  finally { if (timer) clearTimeout(timer); }
}

/** Covers both a stalled connection and a stalled response body. Exactly one
 * fetch is made, including for state-changing requests. */
export async function requestJson<T>(url: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<{ response: Response; data: T }> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (init.signal?.aborted) controller.abort();
  init.signal?.addEventListener('abort', abort, { once: true });
  const work = (async () => {
    let response: Response;
    try { response = await fetch(url, { credentials: 'same-origin', ...init, signal: controller.signal }); }
    catch { throw new ClientRequestError('network'); }
    let data: T;
    try { data = await response.json() as T; }
    catch { throw new ClientRequestError('invalid-response'); }
    return { response, data };
  })();
  try { return await withDeadline(work, timeoutMs, abort); }
  finally { init.signal?.removeEventListener('abort', abort); }
}

/** Generate only inside a user event. Passing the same ref keeps retries on the
 * same operation, without browser storage or rendering a random input value. */
export function operationForAttempt(reference: { current: string | null }, generate: () => string = () => crypto.randomUUID()) {
  if (!reference.current) reference.current = generate();
  return reference.current;
}

/** The ref closes the same-tick double-submit gap. Transition-owned state keeps
 * the controls busy until the refreshed/navigated route has actually committed. */
export function useActionProgress() {
  const active = useRef(false);
  const phase = useRef<'idle' | 'request' | 'transition' | 'external'>('idle');
  const [requesting, setRequesting] = useState(false);
  const [label, setLabel] = useState('Working…');
  const [transitionCount, setTransitionCount] = useState(0);
  const [transitioning, startTransition] = useTransition();

  useEffect(() => {
    if (transitionCount > 0 && !transitioning && phase.current === 'transition') {
      active.current = false;
      phase.current = 'idle';
    }
  }, [transitionCount, transitioning]);

  function begin(message: string) {
    if (active.current) return false;
    active.current = true;
    phase.current = 'request';
    setLabel(message);
    setRequesting(true);
    return true;
  }

  function updateLabel(message: string) {
    if (phase.current === 'request') setLabel(message);
  }

  function finish() {
    if (phase.current !== 'request') return;
    active.current = false;
    phase.current = 'idle';
    setRequesting(false);
  }

  function transition(work: () => void, message = 'Updating the page…') {
    phase.current = 'transition';
    setLabel(message);
    try {
      startTransition(() => {
        work();
        setRequesting(false);
        setTransitionCount((value) => value + 1);
      });
    } catch (error) {
      phase.current = 'request';
      throw error;
    }
  }

  function external(work: () => void, message = 'Opening the next page…') {
    phase.current = 'external';
    setLabel(message);
    try { work(); }
    catch (error) { phase.current = 'request'; throw error; }
  }

  return { busy: requesting || transitioning, label, begin, updateLabel, finish, transition, external };
}
