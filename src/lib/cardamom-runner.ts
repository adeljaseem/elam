export type RunnerPoint = { x: number; y: number };
export type RunnerPosition = RunnerPoint & { vx: number; vy: number };
export type RunnerBounds = { left: number; top: number; right: number; bottom: number };

export function runnerAllowedPath(path: string | null) {
  return !!path && !/^\/(?:admin|checkout|pay|track|tracking|api|auth|version)(?:\/|$)/.test(path);
}

export function clampRunnerPoint(point: RunnerPoint, bounds: RunnerBounds): RunnerPoint {
  return {
    x: Math.min(Math.max(bounds.left, bounds.right), Math.max(bounds.left, point.x)),
    y: Math.min(Math.max(bounds.top, bounds.bottom), Math.max(bounds.top, point.y)),
  };
}

/** Leave space around the real pointer; approach from the other side at edges. */
export function runnerTarget(point: RunnerPoint, bounds: RunnerBounds): RunnerPoint {
  return clampRunnerPoint({
    x: point.x - 36 < bounds.left ? point.x + 36 : point.x - 36,
    y: point.y + 34 > bounds.bottom ? point.y - 34 : point.y + 34,
  }, bounds);
}

/** Damped chase with a bounded time step, no physics dependency or global clock. */
export function advanceRunner(position: RunnerPosition, target: RunnerPoint, seconds: number, maximumSpeed = 640): RunnerPosition {
  const dt = Math.max(0, Math.min(1 / 30, seconds));
  let vx = position.vx + ((target.x - position.x) * 78 - position.vx * 18) * dt;
  let vy = position.vy + ((target.y - position.y) * 78 - position.vy * 18) * dt;
  const speed = Math.hypot(vx, vy);
  if (speed > maximumSpeed) { vx *= maximumSpeed / speed; vy *= maximumSpeed / speed; }
  return { x: position.x + vx * dt, y: position.y + vy * dt, vx, vy };
}

export function isRunnerTap(input: {
  elapsedMs: number;
  maximumDistance: number;
  scrollChanged: boolean;
  cancelled: boolean;
  primary: boolean;
  contactsRemaining: number;
}) {
  return !input.cancelled && input.primary && input.contactsRemaining === 0 &&
    !input.scrollChanged && input.elapsedMs >= 0 && input.elapsedMs <= 450 && input.maximumDistance <= 10;
}
