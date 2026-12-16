import type { NotificationChannel } from './types';

export type NotificationEnvironment = Record<string, string | undefined>;
export type NotificationCheck = { key: string; ready: boolean; help: string };
export type NotificationCapabilities = {
  enabled: boolean;
  active: boolean;
  production: boolean;
  ownerEmail: boolean;
  ownerTelegram: boolean;
  ownerWhatsApp: boolean;
  customerEmail: boolean;
  customerWhatsApp: boolean;
  ownerChannels: NotificationChannel[];
  customerChannels: NotificationChannel[];
  checks: NotificationCheck[];
};

/** SERVER USE ONLY. Never serialize this object; capabilities contain no secrets. */
export type NotificationConfig = {
  enabled: boolean;
  active: boolean;
  production: boolean;
  siteOrigin: string;
  email: { apiKey: string; from: string; ownerEmail: string } | null;
  telegram: { botToken: string; chatId: string } | null;
  whatsapp: {
    accessToken: string;
    phoneNumberId: string;
    apiVersion: string;
    language: string;
    ownerNumber: string;
    ownerTemplate: string;
    customerTemplate: string;
    ownerOptIn: boolean;
  } | null;
  capabilities: NotificationCapabilities;
};

function value(env: NotificationEnvironment, key: string) {
  return env[key]?.trim() || '';
}

export function validNotificationEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email);
}

function validSender(sender: string): boolean {
  if (!sender || sender.length > 320 || /[\r\n\u0000]/.test(sender)) return false;
  if (validNotificationEmail(sender)) return true;
  const parts = sender.match(/^[^<>\r\n]+<([^<>]+)>$/);
  return Boolean(parts && validNotificationEmail(parts[1]));
}

/** Phone-only destinations: usernames and raw links are never accepted. */
export function notificationPhone(phone: string, allowIndianLocal = false): string {
  const clean = phone.trim().replace(/[\s()+-]/g, '');
  if (allowIndianLocal && /^[6-9]\d{9}$/.test(clean)) return '91' + clean;
  return /^[1-9]\d{7,14}$/.test(clean) ? clean : '';
}

export function canonicalNotificationOrigin(input: string): string {
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
      || url.pathname !== '/' || url.port || !url.hostname.includes('.')
      || url.hostname.endsWith('.localhost') || /^[\d.]+$/.test(url.hostname)) return '';
    return url.origin;
  } catch { return ''; }
}

/** A preview, local server or unknown Netlify context must never send live alerts. */
export function notificationProduction(env: NotificationEnvironment): boolean {
  if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') return false;
  const contexts = [value(env, 'CONTEXT'), value(env, 'NETLIFY_CONTEXT')].filter(Boolean);
  if (contexts.some(context => context !== 'production')) return false;
  // CONTEXT is not guaranteed in Netlify function runtimes. Set this variable
  // in Netlify's Production context ONLY, never for all deploy contexts.
  return value(env, 'ELAM_NOTIFICATION_RUNTIME') === 'production';
}

/** Read only in server modules. A public support number is never an alert opt-in. */
export function notificationConfig(env: NotificationEnvironment = process.env): NotificationConfig {
  const enabled = value(env, 'ELAM_NOTIFICATIONS_ENABLED') === 'true';
  const production = notificationProduction(env);
  const siteOrigin = canonicalNotificationOrigin(value(env, 'SITE_URL'));
  const active = enabled && production && Boolean(siteOrigin);

  const apiKey = value(env, 'RESEND_API_KEY');
  const from = value(env, 'ELAM_EMAIL_FROM');
  const ownerAddress = value(env, 'ELAM_OWNER_EMAIL');
  const email = /^re_[A-Za-z0-9_-]+$/.test(apiKey) && validSender(from)
    ? { apiKey, from, ownerEmail: validNotificationEmail(ownerAddress) ? ownerAddress : '' } : null;

  const botToken = value(env, 'TELEGRAM_BOT_TOKEN');
  const chatId = value(env, 'ELAM_TELEGRAM_CHAT_ID');
  // Numeric chat IDs prevent a mistyped public channel username leaking order alerts.
  const telegram = /^\d+:[A-Za-z0-9_-]+$/.test(botToken) && /^-?[1-9]\d{0,19}$/.test(chatId)
    ? { botToken, chatId } : null;

  const accessToken = value(env, 'WHATSAPP_ACCESS_TOKEN');
  const phoneNumberId = value(env, 'WHATSAPP_PHONE_NUMBER_ID');
  const apiVersion = value(env, 'WHATSAPP_API_VERSION');
  const language = value(env, 'ELAM_WHATSAPP_TEMPLATE_LANGUAGE');
  const ownerNumber = notificationPhone(value(env, 'ELAM_WHATSAPP_OWNER_NUMBER'));
  const template = (key: string) => /^[a-z0-9_]{1,512}$/.test(value(env, key)) ? value(env, key) : '';
  const whatsapp = accessToken && !/\s/.test(accessToken) && /^\d{5,30}$/.test(phoneNumberId)
    && /^v[1-9]\d{0,2}\.\d{1,2}$/.test(apiVersion) && /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)
    ? { accessToken, phoneNumberId, apiVersion, language, ownerNumber,
      ownerTemplate: template('ELAM_WHATSAPP_OWNER_TEMPLATE'),
      customerTemplate: template('ELAM_WHATSAPP_CUSTOMER_TEMPLATE'),
      ownerOptIn: value(env, 'ELAM_WHATSAPP_OWNER_OPT_IN') === 'true' } : null;

  const ownerEmail = active && Boolean(email?.ownerEmail);
  const ownerTelegram = active && Boolean(telegram);
  const ownerWhatsApp = active && Boolean(whatsapp?.ownerNumber && whatsapp.ownerTemplate && whatsapp.ownerOptIn);
  const customerEmail = active && Boolean(email);
  const customerWhatsApp = active && Boolean(whatsapp?.customerTemplate);
  const ownerChannels: NotificationChannel[] = [];
  const customerChannels: NotificationChannel[] = [];
  if (ownerEmail) ownerChannels.push('email');
  if (ownerTelegram) ownerChannels.push('telegram');
  if (ownerWhatsApp) ownerChannels.push('whatsapp');
  if (customerEmail) customerChannels.push('email');
  if (customerWhatsApp) customerChannels.push('whatsapp');

  const checks: NotificationCheck[] = [
    { key: 'enabled', ready: enabled, help: enabled ? 'Order notifications are enabled.' : 'Set ELAM_NOTIFICATIONS_ENABLED=true after configuring a channel.' },
    { key: 'production', ready: production, help: production ? 'This is an enabled production runtime.' : 'Set ELAM_NOTIFICATION_RUNTIME=production in the Production deploy context only; previews and development never send.' },
    { key: 'origin', ready: Boolean(siteOrigin), help: siteOrigin ? 'Order links use the canonical HTTPS site address.' : 'SITE_URL must be your public HTTPS origin, without a path, query or credentials.' },
    { key: 'email', ready: Boolean(email), help: email ? 'Email sender is configured; the sending domain must also be verified in Resend.' : 'Email needs RESEND_API_KEY and ELAM_EMAIL_FROM on a verified domain.' },
    { key: 'owner_email', ready: Boolean(email?.ownerEmail), help: email?.ownerEmail ? 'An owner email destination is configured.' : 'Owner email alerts also need ELAM_OWNER_EMAIL.' },
    { key: 'telegram', ready: Boolean(telegram), help: telegram ? 'An owner Telegram destination is configured; start the bot in that chat.' : 'Owner Telegram alerts need TELEGRAM_BOT_TOKEN and a numeric ELAM_TELEGRAM_CHAT_ID.' },
    { key: 'customer_whatsapp', ready: Boolean(whatsapp?.customerTemplate), help: whatsapp?.customerTemplate ? 'Customer WhatsApp is configured; an approved matching template and customer opt-in are required.' : 'Optional WhatsApp needs the Cloud API token, phone ID, supported API version, template language and customer template.' },
    { key: 'owner_whatsapp', ready: Boolean(whatsapp?.ownerNumber && whatsapp.ownerTemplate && whatsapp.ownerOptIn), help: whatsapp?.ownerNumber && whatsapp.ownerTemplate && whatsapp.ownerOptIn ? 'Owner WhatsApp destination and permission are configured.' : 'Optional owner WhatsApp also needs ELAM_WHATSAPP_OWNER_NUMBER, ELAM_WHATSAPP_OWNER_TEMPLATE and ELAM_WHATSAPP_OWNER_OPT_IN=true.' },
  ];
  const capabilities: NotificationCapabilities = { enabled, active, production, ownerEmail, ownerTelegram,
    ownerWhatsApp, customerEmail, customerWhatsApp, ownerChannels, customerChannels, checks };
  return { enabled, active, production, siteOrigin, email, telegram, whatsapp, capabilities };
}

/** Safe for an authenticated admin view; no tokens, addresses, phone IDs or chat IDs. */
export function notificationCapabilities(env: NotificationEnvironment = process.env): NotificationCapabilities {
  return notificationConfig(env).capabilities;
}
