import { notificationConfig, notificationPhone, validNotificationEmail, type NotificationConfig } from './config';
import { renderNotification, validNotificationSnapshot } from './messages';
import type { NotificationDelivery, NotificationSendResult } from './types';

const TIMEOUT_MS = 8_000;
// Resend keeps keys for 24 hours. Leave a minute for transmission/clock skew.
const EMAIL_RETRY_WINDOW_MS = 24 * 60 * 60 * 1_000 - 60_000;
type JsonObject = Record<string, unknown>;
const object = (value: unknown): value is JsonObject => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const retry = (error: string, retryAfterSeconds?: number): NotificationSendResult => {
  // Never shorten a provider embargo to fit our bounded queue. An operator can
  // review a long or malformed wait and decide whether a later resend is safe.
  if (retryAfterSeconds !== undefined && (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds > 86_400)) {
    return { outcome: 'failed', error: 'provider_wait_requires_review' };
  }
  return { outcome: 'retry', error, ...(retryAfterSeconds && retryAfterSeconds > 0 ? { retryAfterSeconds } : {}) };
};
const failed = (error: string): NotificationSendResult => ({ outcome: 'failed', error });
const unknown = (error: string): NotificationSendResult => ({ outcome: 'unknown', error });
const skipped = (error: string): NotificationSendResult => ({ outcome: 'skipped', error });
const accepted = (providerId: string): NotificationSendResult => ({ outcome: 'sent', providerId });

type ResponseResult = { kind: 'response'; status: number; ok: boolean; data: unknown; retryAfter?: number }
  | { kind: 'timeout' | 'transport' };

function delaySeconds(input: unknown): number | undefined {
  if (input === undefined || input === null) return undefined;
  const seconds = typeof input === 'string' && /^\d+$/.test(input) ? Number(input) : input;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return Number.NaN;
  return Math.max(0, Math.ceil(seconds));
}

function retryHeader(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return delaySeconds(value);
  const date = Date.parse(value);
  return Number.isFinite(date) ? delaySeconds((date - Date.now()) / 1_000) : Number.NaN;
}

/** One request only. The race also bounds a transport/body reader that ignores abort. */
async function postJson(url: string, headers: Record<string, string>, body: unknown,
  transport: typeof fetch): Promise<ResponseResult> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<ResponseResult>(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve({ kind: 'timeout' }); }, TIMEOUT_MS);
  });
  const request = (async (): Promise<ResponseResult> => {
    try {
      const response = await transport(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body), cache: 'no-store', redirect: 'error', signal: controller.signal });
      let data: unknown;
      try { data = await response.json(); } catch { data = null; }
      return { kind: 'response', status: response.status, ok: response.ok, data, retryAfter: retryHeader(response.headers.get('retry-after')) };
    } catch {
      // Never propagate errors: Telegram URLs contain a token and provider errors can contain PII.
      return { kind: controller.signal.aborted ? 'timeout' : 'transport' };
    }
  })();
  try { return await Promise.race([request, deadline]); }
  finally { if (timer) clearTimeout(timer); }
}

function idempotencyExpired(delivery: NotificationDelivery): boolean {
  if (delivery.attempts <= 1) return false;
  const first = delivery.first_attempt_at && Date.parse(delivery.first_attempt_at);
  return typeof first !== 'number' || !Number.isFinite(first) || Date.now() - first >= EMAIL_RETRY_WINDOW_MS;
}

/**
 * Server-only send boundary. The worker owns leases/retries; this function never
 * loops or sends a second request. `sent` means provider ACCEPTANCE, not delivery.
 * HTTP timeouts from Telegram/WhatsApp remain unknown and must not auto-retry.
 */
export async function sendNotification(delivery: NotificationDelivery,
  config: NotificationConfig = notificationConfig(), transport: typeof fetch = fetch): Promise<NotificationSendResult> {
  if (!config.active) return skipped('notifications_disabled');
  if (!validNotificationSnapshot(delivery.snapshot)) return failed('invalid_snapshot');
  const s = delivery.snapshot;
  if (s.payment_provider === 'razorpay' && s.gateway_mode !== 'live') return skipped('test_payment');
  if (!['owner', 'customer'].includes(delivery.audience)) return failed('invalid_audience');
  if (delivery.event === 'created' && s.payment_status !== 'pending') return skipped('obsolete_payment_request');
  if (['paid', 'payment_captured'].includes(delivery.event) && s.payment_status !== 'paid') return skipped('unconfirmed_payment');
  let message: ReturnType<typeof renderNotification>;
  try { message = renderNotification(s, delivery.audience, config.siteOrigin, delivery.event); }
  catch { return failed('invalid_message'); }

  if (delivery.channel === 'email') {
    if (!config.email) return failed('email_not_configured');
    const to = delivery.audience === 'owner' ? config.email.ownerEmail : s.email.trim();
    if (!to) return delivery.audience === 'owner' ? failed('owner_email_not_configured') : skipped('email_not_provided');
    if (!validNotificationEmail(to)) return failed('invalid_email');
    if (!/^[A-Za-z0-9_./:-]{1,256}$/.test(delivery.idempotency_key)) return failed('invalid_idempotency_key');
    if (idempotencyExpired(delivery)) return unknown('email_idempotency_window_ended');
    const response = await postJson('https://api.resend.com/emails', {
      Authorization: `Bearer ${config.email.apiKey}`, 'Idempotency-Key': delivery.idempotency_key,
    }, { from: config.email.from, to: [to], subject: message.subject, text: message.text, html: message.html }, transport);
    if (response.kind !== 'response') return retry(response.kind === 'timeout' ? 'email_timeout' : 'email_connection');
    const data = response.data;
    if (response.ok && object(data) && typeof data.id === 'string' && /^[A-Za-z0-9_-]{8,160}$/.test(data.id)
      && !data.error && !data.name) return accepted(data.id);
    if (response.status === 409) {
      return object(data) && data.name === 'concurrent_idempotent_requests'
        ? retry('email_request_in_progress', response.retryAfter)
        : failed('email_idempotency_conflict');
    }
    if (response.status === 429) return retry('email_rate_limit', response.retryAfter);
    if (response.status === 408 || response.status >= 500) return retry('email_unavailable', response.retryAfter);
    if (!response.ok) return failed('email_rejected');
    // Missing acknowledgement may still mean accepted; the SAME key makes retry safe.
    return retry('email_invalid_acknowledgement');
  }

  if (delivery.channel === 'telegram') {
    if (delivery.audience !== 'owner') return skipped('telegram_owner_only');
    if (!config.telegram) return failed('telegram_not_configured');
    const response = await postJson(`https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`, {}, {
      chat_id: config.telegram.chatId, text: message.shortText,
      link_preview_options: { is_disabled: true }, protect_content: true,
      // No parse_mode: names and product text remain literal, not executable markup.
    }, transport);
    if (response.kind !== 'response') return unknown(response.kind === 'timeout' ? 'telegram_timeout' : 'telegram_connection');
    const data = response.data;
    if (response.ok && object(data) && data.ok === true && object(data.result)
      && Number.isSafeInteger(data.result.message_id) && Number(data.result.message_id) >= 0) return accepted(String(data.result.message_id));
    if (object(data) && data.ok === false && Number.isInteger(data.error_code)) {
      const code = Number(data.error_code);
      const delay = object(data.parameters) ? delaySeconds(data.parameters.retry_after) : undefined;
      if (code === 429) return retry('telegram_rate_limit', delay ?? response.retryAfter);
      if (code >= 500) return retry('telegram_unavailable', response.retryAfter);
      return failed('telegram_rejected');
    }
    if (response.status === 429) return retry('telegram_rate_limit', response.retryAfter);
    if (response.status >= 400 && response.status < 500 && response.status !== 408) return failed('telegram_rejected');
    return unknown('telegram_invalid_acknowledgement');
  }

  if (delivery.channel === 'whatsapp') {
    if (!config.whatsapp) return failed('whatsapp_not_configured');
    const customer = delivery.audience === 'customer';
    if (customer && delivery.whatsapp_opt_in !== true) return skipped('whatsapp_no_consent');
    if (!customer && !config.whatsapp.ownerOptIn) return skipped('whatsapp_no_owner_consent');
    const to = customer ? notificationPhone(s.phone, true) : config.whatsapp.ownerNumber;
    const template = customer ? config.whatsapp.customerTemplate : config.whatsapp.ownerTemplate;
    if (!to) return customer ? skipped('whatsapp_no_recipient') : failed('whatsapp_owner_not_configured');
    if (!template) return failed('whatsapp_no_template');
    const response = await postJson(`https://graph.facebook.com/${config.whatsapp.apiVersion}/${config.whatsapp.phoneNumberId}/messages`, {
      Authorization: `Bearer ${config.whatsapp.accessToken}`,
    }, {
      messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template',
      template: { name: template, language: { code: config.whatsapp.language }, components: [{ type: 'body',
        parameters: message.templateParameters.map(text => ({ type: 'text', text })) }] },
    }, transport);
    if (response.kind !== 'response') return unknown(response.kind === 'timeout' ? 'whatsapp_timeout' : 'whatsapp_connection');
    const data = response.data;
    if (response.ok && object(data) && !data.error && Array.isArray(data.messages)
      && data.messages.length === 1 && object(data.messages[0]) && typeof data.messages[0].id === 'string'
      && /^[A-Za-z0-9._:=+/-]{1,512}$/.test(data.messages[0].id)) return accepted(data.messages[0].id);
    if (object(data) && object(data.error) && Number.isInteger(data.error.code)) {
      const code = Number(data.error.code);
      if ([4, 17, 32, 341, 613, 130429, 131056].includes(code) || response.status === 429) return retry('whatsapp_rate_limit', response.retryAfter);
      if ([1, 2, 131000, 131016].includes(code) || data.error.is_transient === true) return retry('whatsapp_unavailable', response.retryAfter);
      return failed('whatsapp_rejected');
    }
    if (response.status === 429) return retry('whatsapp_rate_limit', response.retryAfter);
    if (response.status >= 400 && response.status < 500 && response.status !== 408) return failed('whatsapp_rejected');
    return unknown('whatsapp_invalid_acknowledgement');
  }
  return failed('invalid_channel');
}
