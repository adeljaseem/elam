import { adminSession } from '@/lib/supabase';
import { FormError, requireOrigin } from '@/lib/http';
import { paymentFailure, paymentJson } from '@/lib/payment-http';
import { paymentProvider, razorpayConfigurationIssues, razorpayMode } from '@/lib/payment-config';
import { razorpayConfiguration } from '@/lib/razorpay/server';
import { GatewayError } from '@/lib/razorpay/client';
import { describeGatewayError } from '@/lib/razorpay/diagnostics';

export const runtime = 'nodejs';

/** An administrator checks this deployment's API access without creating an
 * order, collecting a payment or returning any provider records/credentials. */
export async function POST(req: Request) {
  let administrator = false;
  try {
    requireOrigin(req);
    if (!await adminSession()) throw new FormError('Administrator sign-in required.', 403);
    administrator = true;
    const config = razorpayConfiguration();
    await config.api.checkConnection();
    return paymentJson({
      mode: config.mode,
      selectedProvider: paymentProvider(),
      message: `Razorpay accepted this server’s ${config.mode === 'live' ? 'Live' : 'Test'} API credentials.`,
      adminHelp: (config.mode === 'test'
        ? 'This deployment is using Test mode. Set the matching Live API key pair in Netlify’s Production environment and deploy again before accepting real payments. '
        : '') + 'This checks API access; it does not verify website approval, webhook delivery or payment capture.',
    });
  } catch (error) {
    const failure = paymentFailure(error, 'connection');
    // Do not disclose the configured mode/provider or administration guidance
    // until both the request origin and the administrator session are verified.
    if (!administrator) return failure;
    const body = await failure.json();
    const issues = razorpayConfigurationIssues();
    const adminHelp = error instanceof GatewayError ? describeGatewayError(error).adminHelp
      : issues.length
        ? issues.join('. ') + '. Update the Production environment variables in Netlify, then deploy again.'
        : 'Check the server’s payment diagnostic code in Netlify function logs. Keep API secrets and customer details private.';
    return paymentJson({ ...body, mode: razorpayMode(), selectedProvider: paymentProvider(), adminHelp }, failure.status);
  }
}
