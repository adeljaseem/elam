import { FormError } from '../form-error';
import { GatewayError, type GatewayFailureKind } from './client';
import { GatewayIntegrityError } from './protocol';

export type PaymentOperation = 'order' | 'status' | 'verify' | 'webhook' | 'connection';

const failures: Record<GatewayFailureKind, { code: string; message: string; adminHelp: string }> = {
  authentication: {
    code: 'ELAM-RAZORPAY-AUTH',
    message: 'ELAM needs to reconnect secure payments. Please contact ELAM with your order reference.',
    adminHelp: 'Razorpay rejected the API credentials. In Netlify Production, replace RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET with the matching pair from the same Razorpay account and mode, then publish a new deploy. The webhook secret is a separate value.',
  },
  access: {
    code: 'ELAM-RAZORPAY-ACCESS',
    message: 'Secure payments need attention from ELAM. Please contact ELAM with your order reference.',
    adminHelp: 'Razorpay denied API access. Check the account activation, website approval and API-key IP restrictions in the matching Razorpay mode. Confirm that the deployed server is permitted to use this key; do not add a guessed IP address.',
  },
  request: {
    code: 'ELAM-RAZORPAY-REQUEST',
    message: 'Razorpay could not prepare this payment request. Please contact ELAM with your order reference.',
    adminHelp: 'Razorpay rejected the API request. Confirm the deployed key pair, account and Test/Live mode. A successful connection check does not validate a particular saved order; inspect its matching Razorpay record and the sanitized operation/status in the function log.',
  },
  rate_limit: {
    code: 'ELAM-RAZORPAY-LIMIT',
    message: 'Secure payments are busy. Please wait a moment before checking this same order again.',
    adminHelp: 'Razorpay rate-limited the request. Wait before retrying, and check for repeated requests in the function logs.',
  },
  network: {
    code: 'ELAM-RAZORPAY-NETWORK',
    message: 'We could not reach the secure payment service. Please check this same order again shortly.',
    adminHelp: 'The deployed server could not reach the Razorpay API. Check provider availability and server network access, then run this connection check again. No credential or provider response text is logged.',
  },
  timeout: {
    code: 'ELAM-RAZORPAY-TIMEOUT',
    message: 'The secure payment service took too long to reply. Please check the status of this same order.',
    adminHelp: 'The Razorpay API did not reply within the request deadline. An order-creation timeout remains uncertain and is recovered by its existing reference; do not create a replacement payment to dismiss this error.',
  },
  response: {
    code: 'ELAM-RAZORPAY-RESPONSE',
    message: 'The payment service returned an unexpected response. Please contact ELAM with your order reference.',
    adminHelp: 'The provider response could not be read or validated. Inspect the sanitized operation/status in the function log. Keep payment confirmation blocked until the response can be verified.',
  },
  unavailable: {
    code: 'ELAM-RAZORPAY-SERVICE',
    message: 'The secure payment service is temporarily unavailable. Please check this same order again shortly.',
    adminHelp: 'Razorpay returned a service error. Wait and check the same order again. If it persists, review the provider status and sanitized function log.',
  },
};

export function describeGatewayError(error: GatewayError) {
  return failures[error.kind] || failures.unavailable;
}

/** Only fixed messages and codes cross the public payment boundary. */
export function paymentErrorReply(error: unknown, operation: PaymentOperation = 'status') {
  if (error instanceof FormError) return { status: error.status, body: {
    message: error.message, ...(error.code ? { code: error.code } : {}),
  } };
  const detail = error instanceof GatewayError ? describeGatewayError(error)
    : error instanceof GatewayIntegrityError
      ? { code: 'ELAM-PAYMENT-MISMATCH', message: 'The payment details could not be matched to this order. Please contact ELAM.' }
      : { code: 'ELAM-PAYMENT-UNAVAILABLE', message: 'The payment service could not complete this request. Please contact ELAM.' };
  const context = operation === 'order' ? 'Secure checkout could not open. '
    : operation === 'connection' ? 'The Razorpay connection check did not pass. '
    : operation === 'webhook' ? 'The payment notification could not be processed. '
    : 'Payment confirmation is unavailable. ';
  return { status: 503, body: {
    code: detail.code,
    message: context + detail.message + ' If you have already paid, do not pay again. Reference: ' + detail.code + '.',
  } };
}

/** Deliberately excludes error.message, stack, paths, provider bodies, IDs,
 * request payloads, headers and all credentials. */
export function paymentDiagnostic(error: unknown, operation: PaymentOperation, mode: unknown) {
  const { body } = paymentErrorReply(error, operation);
  return {
    code: body.code || 'ELAM-PAYMENT-UNAVAILABLE',
    operation,
    mode: mode === 'live' || mode === 'test' ? mode : 'unconfigured',
    ...(error instanceof GatewayError ? {
      providerOperation: error.operation,
      kind: error.kind,
      providerStatus: error.providerStatus !== null && Number.isInteger(error.providerStatus) &&
        error.providerStatus >= 100 && error.providerStatus <= 599 ? error.providerStatus : null,
    } : {}),
  };
}
