import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const project = fileURLToPath(new URL('../', import.meta.url));
const { version } = require('../package.json');
const nextPackage = require.resolve('next/package.json');
const cli = resolve(dirname(nextPackage), require(nextPackage).bin.next);
const host = '127.0.0.1';
const port = '3107';
const origin = `http://${host}:${port}`;

console.log(`ELAM Pantry ${version}\nFolder: ${project}\nLocal address: ${origin}`);
const run = spawnSync(process.execPath, [cli, 'dev', '--webpack', '--hostname', host, '--port', port], {
  cwd: project,
  stdio: 'inherit',
  env: { ...process.env, SITE_URL: origin },
});
if (run.error) console.error(run.error.message);
process.exitCode = run.status ?? (run.signal === 'SIGINT' ? 130 : 1);
