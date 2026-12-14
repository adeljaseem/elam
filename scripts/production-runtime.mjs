import { spawn } from 'node:child_process';

/** Read only process environment: the host injects production variables. */
export function productionRuntimeConfig(env = process.env) {
  const rawPort = env.PORT === undefined ? '3000' : env.PORT;
  if (!/^\d+$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65535) {
    throw new Error('PORT must be a whole number from 1 to 65535.');
  }
  const flag = env.ELAM_RUN_MAINTENANCE ?? 'false';
  if (flag !== 'true' && flag !== 'false') {
    throw new Error('ELAM_RUN_MAINTENANCE must be true or false.');
  }
  const secret = env.ELAM_MAINTENANCE_SECRET || '';
  if (flag === 'true' && (secret.length < 32 || !/^[\x21-\x7e]+$/.test(secret))) {
    throw new Error('ELAM_MAINTENANCE_SECRET must contain at least 32 printable characters without spaces when maintenance is enabled.');
  }
  return { port: Number(rawPort), maintenance: flag === 'true', secret };
}

/**
 * One bounded local request at a time. Aborting our fetch does not roll back
 * database work already accepted by Next. Durable inbox leases and idempotent
 * payment RPCs remain the authority during restarts and overlapping deploys.
 */
export function createMaintenanceRunner({ port, secret, fetchImpl = fetch,
  log = console.log, requestTimeoutMs = 65_000, readinessTimeoutMs = 5_000 }) {
  const origin = `http://127.0.0.1:${port}`;
  let active = false;
  let ready = false;
  let stopped = false;
  let controller;

  async function request(path, options, timeoutMs, read) {
    controller = new AbortController();
    const timeout = setTimeout(() => controller?.abort(), timeoutMs);
    try {
      const response = await fetchImpl(origin + path, {
        ...options, redirect: 'error', cache: 'no-store', signal: controller.signal,
      });
      // Keep the deadline active while consuming the body as well as headers.
      return await read(response);
    } finally {
      clearTimeout(timeout);
      controller = undefined;
    }
  }

  return {
    async tick() {
      if (stopped || active) return 'skipped';
      active = true;
      try {
        if (!ready) {
          ready = await request('/version', { method: 'GET' }, readinessTimeoutMs, async response => {
            if (!response.ok) { await response.body?.cancel(); return false; }
            return (await response.text()).startsWith('ELAM Pantry ');
          });
          if (!ready || stopped) return 'waiting';
          log('[ELAM maintenance] Server ready; background payment retries enabled.');
        }
        const result = await request('/api/maintenance/payments', {
          method: 'POST', headers: { Authorization: 'Bearer ' + secret },
        }, requestTimeoutMs, async response => {
          if (!response.ok) {
            await response.body?.cancel();
            return { status: response.status };
          }
          const body = await response.json();
          if (!['released', 'processed', 'failed'].every(key => Number.isSafeInteger(body[key]) && body[key] >= 0)) {
            return { status: response.status, invalid: true };
          }
          return { status: response.status, released: body.released, processed: body.processed, failed: body.failed };
        });
        if (!stopped) {
          if (result.invalid) log('[ELAM maintenance] Unexpected response; check the server deployment.');
          else if (result.status !== 200) log(`[ELAM maintenance] HTTP ${result.status}; saved jobs remain available for retry.`);
          else log(`[ELAM maintenance] released=${result.released} processed=${result.processed} failed=${result.failed}`);
        }
        return 'completed';
      } catch {
        if (!stopped && ready) log('[ELAM maintenance] Request timed out or could not complete; saved jobs remain available for retry.');
        return ready ? 'completed' : 'waiting';
      } finally {
        active = false;
      }
    },
    stop() {
      stopped = true;
      controller?.abort();
    },
  };
}

export function startProductionServer({ project, cli, env = process.env,
  spawnProcess = spawn, signalSource = process, fetchImpl = fetch, log = console.log,
  intervalMs = 60_000, readinessIntervalMs = 1_000, shutdownGraceMs = 75_000,
  requestTimeoutMs = 65_000, readinessTimeoutMs = 5_000 }) {
  const config = productionRuntimeConfig(env);
  const child = spawnProcess(process.execPath,
    [cli, 'start', '--hostname', '0.0.0.0', '--port', String(config.port)],
    { cwd: project, stdio: 'inherit', env: { ...env, NODE_ENV: 'production' } });
  let timer;
  let killTimer;
  let stopping = false;
  let finished = false;
  let finish;
  const closed = new Promise(resolve => { finish = resolve; });
  const runner = config.maintenance ? createMaintenanceRunner({
    ...config, fetchImpl, log, requestTimeoutMs, readinessTimeoutMs,
  }) : null;

  async function cycle() {
    const result = await runner.tick();
    if (!stopping && !finished) timer = setTimeout(cycle, result === 'waiting' ? readinessIntervalMs : intervalMs);
  }

  function stop(signal = 'SIGTERM') {
    if (stopping || finished) return;
    stopping = true;
    clearTimeout(timer);
    runner?.stop();
    // Let Next drain requests and after() callbacks before the hard deadline.
    child.kill(signal);
    killTimer = setTimeout(() => { if (!finished) child.kill('SIGKILL'); }, shutdownGraceMs);
    killTimer.unref?.();
  }
  const onTerm = () => stop('SIGTERM');
  const onInt = () => stop('SIGINT');
  function complete(code) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    clearTimeout(killTimer);
    runner?.stop();
    signalSource.off('SIGTERM', onTerm);
    signalSource.off('SIGINT', onInt);
    finish(code);
  }
  signalSource.on('SIGTERM', onTerm);
  signalSource.on('SIGINT', onInt);
  child.once('error', () => {
    log('[ELAM production] Could not start the Next.js server. Check the installation and build.');
    complete(1);
  });
  child.once('exit', (code, signal) => complete(code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1)));
  if (runner) void cycle();
  return { closed, stop, child };
}
