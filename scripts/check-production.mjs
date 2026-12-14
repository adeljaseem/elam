import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { paymentProvider, paymentReadiness, razorpayMode } from '../src/lib/payment-config.ts';

const placeholder = /YOUR_|REPLACE_|CHANGEME|PLACEHOLDER|<[^>]+>/i;
const value = (env, name) => env[name] || '';

function publicOrigin(input) {
  try {
    const url = new URL(input);
    return url.protocol === 'https:' && !url.username && !url.password &&
      !url.search && !url.hash && url.pathname === '/' &&
      url.hostname.includes('.') && !/^127\.|^10\.|^192\.168\.|^0\./.test(url.hostname) &&
      !/^172\.(1[6-9]|2\d|3[01])\./.test(url.hostname) &&
      !/(^|\.)(localhost|local|test|invalid|example)$/.test(url.hostname) &&
      !/(^|\.)(example\.(com|org|net))$/.test(url.hostname) &&
      !placeholder.test(input);
  } catch { return false; }
}

/** Read-only configuration check; it does not contact or approve any account. */
export function inspectLaunch(env, { payment = 'razorpay-live', stage = 'live' } = {}) {
  const errors = [];
  const warnings = [];
  const required = (name) => {
    const raw = value(env, name);
    if (!raw.trim() || raw !== raw.trim() || placeholder.test(raw)) {
      errors.push(`${name}: enter the actual value without surrounding spaces or placeholders.`);
    }
  };
  const strong = (name) => {
    required(name);
    if (value(env, name).trim().length < 32) errors.push(`${name}: use a separate random secret of at least 32 characters.`);
  };
  if (!['razorpay-live', 'razorpay-test', 'manual-upi'].includes(payment)) {
    return { errors: ['Choose --payment razorpay-live, razorpay-test or manual-upi.'], warnings };
  }
  if (!['live', 'preview'].includes(stage)) {
    return { errors: ['Choose --stage preview or live.'], warnings };
  }
  if (stage === 'live' && payment === 'razorpay-test') {
    errors.push('A public live launch cannot use Razorpay test payments. Use --stage preview for testing.');
  }
  if (!publicOrigin(value(env, 'SITE_URL'))) {
    errors.push('SITE_URL: use the public HTTPS origin only, with no credentials, path, query or fragment.');
  }
  if (!publicOrigin(value(env, 'SUPABASE_URL'))) {
    errors.push('SUPABASE_URL: use the actual project HTTPS origin.');
  }
  for (const name of ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY']) required(name);
  if (value(env, 'SUPABASE_SECRET_KEY').startsWith('sb_publishable_') ||
      (env.SUPABASE_SECRET_KEY && env.SUPABASE_SECRET_KEY === env.SUPABASE_PUBLISHABLE_KEY)) {
    errors.push('SUPABASE_SECRET_KEY: use the server secret/service-role key, not the public key.');
  }
  strong('ELAM_BAG_SECRET');
  if (!['true', 'false'].includes(value(env, 'ENABLE_CHECKOUT'))) errors.push('ENABLE_CHECKOUT: use true or false.');
  if (stage === 'live' && env.ENABLE_CHECKOUT !== 'true') errors.push('ENABLE_CHECKOUT: set true for the final live configuration.');
  if (!['true', 'false'].includes(value(env, 'ELAM_INDEXING_ENABLED'))) errors.push('ELAM_INDEXING_ENABLED: explicitly choose true or false.');
  if (stage === 'preview' && env.ELAM_INDEXING_ENABLED !== 'false') errors.push('ELAM_INDEXING_ENABLED: keep false on previews.');
  if (stage === 'live' && env.ELAM_INDEXING_ENABLED === 'false') warnings.push('Search indexing is off. Set ELAM_INDEXING_ENABLED=true and rebuild when the public site is ready.');
  if (!paymentReadiness(env).ready) errors.push('Payment configuration is incomplete or ELAM_PAYMENT_PROVIDER is invalid. Check the admin Shop status.');

  const secrets = ['ELAM_BAG_SECRET'];
  const maintenanceDriver = env.ELAM_MAINTENANCE_DRIVER || 'node';
  if (!['node', 'netlify'].includes(maintenanceDriver)) {
    errors.push('ELAM_MAINTENANCE_DRIVER: use node or netlify.');
  }
  if (!['true', 'false'].includes(value(env, 'ELAM_RUN_MAINTENANCE'))) {
    errors.push('ELAM_RUN_MAINTENANCE: explicitly choose true or false.');
  }
  if (maintenanceDriver === 'netlify') {
    if (env.ELAM_RUN_MAINTENANCE !== 'false') {
      errors.push('ELAM_RUN_MAINTENANCE: use false on Netlify; its scheduled/background functions run maintenance.');
    }
    warnings.push('Netlify scheduling cannot be verified from environment variables. Check the published elam-payment-dispatch schedule and background-function logs on the host before opening ordering.');
  }
  if (payment.startsWith('razorpay-')) {
    const wantedMode = payment === 'razorpay-live' ? 'live' : 'test';
    if (paymentProvider(env) !== 'razorpay') errors.push('New orders currently select manual UPI. Complete Razorpay settings and use ELAM_PAYMENT_PROVIDER=auto.');
    if (razorpayMode(env) !== wantedMode) errors.push(`RAZORPAY_KEY_ID: use a matching ${wantedMode} key for the intended launch.`);
    required('RAZORPAY_KEY_ID');
    required('RAZORPAY_KEY_SECRET');
    strong('RAZORPAY_WEBHOOK_SECRET');
    secrets.push('RAZORPAY_WEBHOOK_SECRET');
    if (maintenanceDriver === 'node' && env.ELAM_RUN_MAINTENANCE !== 'true') {
      errors.push('ELAM_RUN_MAINTENANCE: set true with start:production on an always-on Node host, or select the netlify maintenance driver.');
    }
  } else {
    if (paymentProvider(env) !== 'manual_upi') errors.push('New orders currently select Razorpay. Use ELAM_PAYMENT_PROVIDER=manual_upi for an intentional manual launch.');
    required('ELAM_MERCHANT_UPI_ID');
    required('ELAM_UPI_PAYEE_NAME');
    warnings.push('Manual UPI requires staff to verify every receiving bank credit before confirming payment.');
  }
  if (env.ELAM_RUN_MAINTENANCE === 'true' || maintenanceDriver === 'netlify' || payment.startsWith('razorpay-')) {
    strong('ELAM_MAINTENANCE_SECRET');
    if (!/^[\x21-\x7e]+$/.test(value(env, 'ELAM_MAINTENANCE_SECRET'))) {
      errors.push('ELAM_MAINTENANCE_SECRET: use printable ASCII without spaces, for example a new 32-byte random hex secret.');
    }
    secrets.push('ELAM_MAINTENANCE_SECRET');
  }
  for (let i = 0; i < secrets.length; i++) {
    for (let j = i + 1; j < secrets.length; j++) {
      if (env[secrets[i]] && env[secrets[i]] === env[secrets[j]]) {
        errors.push(`${secrets[i]} and ${secrets[j]} must use different secrets.`);
      }
    }
  }
  return { errors, warnings };
}

export function main(argv = process.argv.slice(2), env = process.env) {
  let args;
  try {
    args = parseArgs({ args: argv, options: { payment: { type: 'string', default: 'razorpay-live' }, stage: { type: 'string', default: 'live' }, help: { type: 'boolean' } } }).values;
  } catch {
    console.error('Usage: node scripts/check-production.mjs --payment razorpay-live|razorpay-test|manual-upi --stage preview|live');
    return 1;
  }
  if (args.help) {
    console.log('Usage: node scripts/check-production.mjs --payment razorpay-live|razorpay-test|manual-upi --stage preview|live\nReads the current process environment. For a local file use: node --env-file=.env.production.local scripts/check-production.mjs ...\nThis command checks configuration only; it makes no network requests and prints no secret values. Choose ELAM_MAINTENANCE_DRIVER=netlify for the supplied scheduled/background functions, or node for the supplied always-on production runner.');
    return 0;
  }
  const result = inspectLaunch(env, args);
  console.log(`ELAM ${args.stage} configuration check (${args.payment})`);
  for (const item of result.errors) console.error(`FIX: ${item}`);
  for (const item of result.warnings) console.log(`NOTE: ${item}`);
  if (result.errors.length) console.error(`Not ready: ${result.errors.length} configuration issue(s).`);
  else console.log('Configuration checks passed. Still verify account approval, the database, admin access, real webhook delivery and payment outcomes before opening to customers.');
  return result.errors.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
