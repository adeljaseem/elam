export type PaymentProvider = 'razorpay' | 'manual_upi';
export type PaymentMode = 'test' | 'live';
type Env = Record<string, string | undefined>;

export function razorpayMode(env: Env = process.env): PaymentMode | null {
  const match = /^rzp_(test|live)_[A-Za-z0-9]+$/.exec(env.RAZORPAY_KEY_ID || '');
  return match ? match[1] as PaymentMode : null;
}

/** Setting names only: useful for an administrator, without exposing values. */
export function razorpayConfigurationIssues(env: Env = process.env): string[] {
  const issues: string[] = [];
  if (!razorpayMode(env)) issues.push('RAZORPAY_KEY_ID needs the actual rzp_test_ or rzp_live_ key from Razorpay');
  if (!env.RAZORPAY_KEY_SECRET?.trim()) issues.push('RAZORPAY_KEY_SECRET is missing');
  else if (env.RAZORPAY_KEY_SECRET !== env.RAZORPAY_KEY_SECRET.trim()) issues.push('RAZORPAY_KEY_SECRET has surrounding spaces or line breaks; paste the exact API secret');
  if ((env.RAZORPAY_WEBHOOK_SECRET || '').trim().length < 32) issues.push('RAZORPAY_WEBHOOK_SECRET needs a separate secret of at least 32 characters');
  return issues;
}

/** Local configuration only. Never downgrade an existing provider order or
 * switch payment methods because a provider request timed out or failed. */
export function razorpayConfigured(env: Env = process.env): boolean {
  return Boolean(razorpayMode(env) && env.RAZORPAY_KEY_SECRET?.trim() &&
    (env.RAZORPAY_WEBHOOK_SECRET || '').trim().length >= 32);
}

export function paymentProvider(env: Env = process.env): PaymentProvider {
  if (env.ELAM_PAYMENT_PROVIDER?.trim() === 'manual_upi') return 'manual_upi';
  // Unset/auto and older razorpay settings all keep normal UPI available while
  // the gateway is being set up. The selected provider is saved on each order.
  return razorpayConfigured(env) ? 'razorpay' : 'manual_upi';
}

export function paymentReadiness(env: Env) {
  const requested = env.ELAM_PAYMENT_PROVIDER?.trim() || 'auto';
  if (!['auto', 'razorpay', 'manual_upi'].includes(requested)) {
    return { ready: false, label: 'Payment provider', help: 'Set ELAM_PAYMENT_PROVIDER to auto or manual_upi, then restart. The older razorpay value also supports setup fallback.' };
  }
  if (paymentProvider(env) === 'manual_upi') {
    const ready = /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(env.ELAM_MERCHANT_UPI_ID || '') && Boolean(env.ELAM_UPI_PAYEE_NAME?.trim());
    const selection = requested === 'manual_upi'
      ? 'Normal UPI is selected. Use ELAM_PAYMENT_PROVIDER=auto when you want to select configured Razorpay settings.'
      : 'Razorpay is not fully configured, so new orders use normal UPI. Optional Razorpay setup remaining: ' + razorpayConfigurationIssues(env).join('; ') + '. Restart after changing settings.';
    return {
      ready,
      label: 'Normal UPI payment (manual verification)',
      help: selection + (ready
        ? ' Customers can use the QR or UPI app. Check the bank credit and confirm payment in Orders.'
        : ' To use normal UPI, set ELAM_MERCHANT_UPI_ID and ELAM_UPI_PAYEE_NAME privately. Razorpay is optional.'),
    };
  }
  const mode = razorpayMode(env);
  return {
    ready: true,
    label: mode === 'test' ? 'Razorpay test credentials' : 'Razorpay credentials',
    help: 'New orders use Razorpay. Existing orders keep their original payment method. ' +
      (mode === 'test' ? 'Test keys do not collect real money.' : 'Payments are confirmed after provider verification.'),
  };
}
