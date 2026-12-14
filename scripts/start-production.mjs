import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startProductionServer } from './production-runtime.mjs';

const require = createRequire(import.meta.url);
const project = fileURLToPath(new URL('../', import.meta.url));

try {
  const nextPackage = require.resolve('next/package.json');
  const cli = resolve(dirname(nextPackage), require(nextPackage).bin.next);
  const server = startProductionServer({ project, cli });
  process.exitCode = await server.closed;
} catch (error) {
  // Configuration errors name variables only. Never print environment values.
  const safe = error instanceof Error && /^(PORT |ELAM_RUN_MAINTENANCE |ELAM_MAINTENANCE_SECRET )/.test(error.message);
  console.error(safe ? error.message : 'ELAM production could not start. Run npm ci and npm run build before starting.');
  process.exitCode = 1;
}
