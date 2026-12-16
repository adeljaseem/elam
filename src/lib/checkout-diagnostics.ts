/** Public checkout messages are fixed text. Never expose an upstream error body,
 * database query, delivery details or credentials to the customer or logs. */
export const checkoutIssueMessages = {
  'ELAM-CHECKOUT-SCHEMA': 'Ordering is waiting for a shop update. Please contact ELAM and quote ELAM-CHECKOUT-SCHEMA. Keep this checkout and retry the same order after the update.',
  'ELAM-CHECKOUT-ACCESS': 'Ordering is temporarily unavailable. Please contact ELAM and quote ELAM-CHECKOUT-ACCESS. Keep this checkout so we can check the same order.',
  'ELAM-CHECKOUT-CONNECTION': 'The shop connection could not finish checking your order. Retry this same order; please do not pay twice. Reference: ELAM-CHECKOUT-CONNECTION.',
  'ELAM-CHECKOUT-UNKNOWN': 'We could not confirm whether your order was placed. Keep this checkout and retry the same order; please do not pay twice. Reference: ELAM-CHECKOUT-UNKNOWN.',
  'ELAM-CHECKOUT-EXPIRED': 'Your reviewed total has expired. Choose Review order again to check for an existing order before checking the current total.',
  'ELAM-CHECKOUT-RETIRED': 'This checkout has been closed. Review your details and check the current total before continuing.',
} as const;

export type CheckoutIssueCode = keyof typeof checkoutIssueMessages;

export function checkoutIssueMessage(code: unknown): string | null {
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(checkoutIssueMessages, code)
    ? checkoutIssueMessages[code as CheckoutIssueCode] : null;
}

export function checkoutDatabaseDiagnostic(error: unknown) {
  const raw = error && typeof error === 'object' ? error as { code?: unknown; status?: unknown } : {};
  const databaseCode = typeof raw.code === 'string' && /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(raw.code)
    ? raw.code : 'UNAVAILABLE';
  let code: CheckoutIssueCode = 'ELAM-CHECKOUT-UNKNOWN';
  let action = 'Check the database and server connection. Keep the original checkout attempt; never create a replacement payment to clear this error.';
  if (['42703', '42P01', '42883', 'PGRST202', 'PGRST203', 'PGRST204', 'PGRST205'].includes(databaseCode)) {
    code = 'ELAM-CHECKOUT-SCHEMA';
    action = 'For an ELAM 2.6.6 database, apply supabase/migrations/015_order_notifications.sql before deploying 2.6.7, then retry the same order. Older databases also need their missing numbered migrations in order. Do not rerun catalogue seed files.';
  } else if (['42501', '28P01', '28000', 'PGRST301', 'PGRST302', 'PGRST303'].includes(databaseCode) || raw.status === 401 || raw.status === 403) {
    code = 'ELAM-CHECKOUT-ACCESS';
    action = 'Check that SUPABASE_URL and SUPABASE_SECRET_KEY belong to the same project and that the latter is the server secret/service-role key. Restart after correcting settings. Never print key values.';
  } else if ([0, 502, 503, 504].includes(Number(raw.status ?? -1)) || databaseCode.startsWith('08') || ['53300', '53400', '57014', '57P01', '57P02', '57P03', 'PGRST000', 'PGRST001', 'PGRST002', 'PGRST003'].includes(databaseCode)) {
    code = 'ELAM-CHECKOUT-CONNECTION';
    action = 'Check database availability and connection limits, then retry the same checkout. A timed-out write may already have committed.';
  }
  return { code, databaseCode, message: checkoutIssueMessages[code], action };
}
