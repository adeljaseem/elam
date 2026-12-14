/** Explicit opt-in: staging and locally tested deployments must stay out of search. */
export function indexingEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.ELAM_INDEXING_ENABLED === 'true';
}
