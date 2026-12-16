export type NotificationAudience = 'owner' | 'customer';
export type NotificationChannel = 'email' | 'telegram' | 'whatsapp';

export type NotificationLine = {
  product_name: string;
  pack_name: string;
  quantity: number;
  unit_paise: number;
};

/** Immutable, service-role-only event data. Never return this to a public API. */
export type NotificationSnapshot = {
  order_id: string;
  order_no: number;
  reference: string;
  ticket: string;
  customer_name: string;
  email: string;
  phone: string;
  payment_status: string;
  stage: string;
  article: string | null;
  subtotal_paise: number;
  postage_paise: number;
  total_paise: number;
  payment_provider: string;
  gateway_mode: string | null;
  gateway_refunded_paise: number;
  gateway_refund_pending: boolean;
  event_type: string;
  event_at: string;
  lines: NotificationLine[];
  whatsapp_opt_in: boolean;
};

/** Claimed by an atomic database lease, not assembled from a browser request. */
export type NotificationDelivery = {
  id: string;
  event_id: string;
  event: string;
  audience: NotificationAudience;
  channel: NotificationChannel;
  snapshot: NotificationSnapshot;
  attempts: number;
  first_attempt_at: string | null;
  idempotency_key: string;
  /** The CURRENT order preference; the immutable event may predate consent. */
  whatsapp_opt_in?: boolean;
  whatsapp_opt_in_at?: string | null;
};

export type NotificationSendResult = {
  /** `sent` means accepted by the provider; it is not a delivery/read receipt. */
  outcome: 'sent' | 'retry' | 'failed' | 'skipped' | 'unknown';
  providerId?: string;
  /** A fixed diagnostic code only, never a raw provider error or recipient. */
  error?: string;
  retryAfterSeconds?: number;
};

export type RenderedNotification = {
  subject: string;
  text: string;
  html: string;
  shortText: string;
  /** Positional BODY parameters {{1}}..{{5}} for the documented templates. */
  templateParameters: [string, string, string, string, string];
};
