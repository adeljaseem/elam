import type { RazorpayOrder, RazorpayPayment, RazorpayRefund } from './protocol';

export type GatewayFailureKind = 'authentication' | 'access' | 'request' | 'rate_limit' | 'network' | 'timeout' | 'response' | 'unavailable';
export type GatewayOperation = 'order_create' | 'order_read' | 'order_find' | 'payment_read' | 'payment_list' | 'refund_list' | 'connection_check' | 'unknown';

export class GatewayError extends Error {
  constructor(public retrySafe = false, public status = 503,
    public kind: GatewayFailureKind = 'unavailable', public operation: GatewayOperation = 'unknown',
    public providerStatus: number | null = null) {
    super('Payment service is temporarily unavailable. Check the status before trying to pay again.');
  }
}

function httpFailureKind(status: number): GatewayFailureKind {
  if (status === 401) return 'authentication';
  if (status === 403) return 'access';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 429) return 'rate_limit';
  return status >= 400 && status < 500 ? 'request' : 'unavailable';
}

/** Server-to-server calls only. Credentials are supplied by the server wrapper.
 * No mutation is automatically retried. The injected fetch is for isolated tests. */
export class RazorpayClient {
  constructor(private keyId: string, private keySecret: string, private transport: typeof fetch = fetch) {}
  private async request<T>(operation: GatewayOperation, path: string, body?: unknown): Promise<T> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { abort.abort(); reject(new GatewayError(false, 504, 'timeout', operation)); }, 12_000);
    });
    const work = (async () => {
      let response: Response;
      try {
        response = await this.transport('https://api.razorpay.com/v1/' + path, {
          method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal: abort.signal,
          headers: { Authorization: 'Basic ' + Buffer.from(this.keyId + ':' + this.keySecret).toString('base64'), 'Content-Type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      } catch { throw new GatewayError(false, 503, 'network', operation); }
      // A timeout or conflict response can describe an unresolved earlier
      // creation. Keep receipt reconciliation instead of permitting a fresh POST.
      if (!response.ok) {
        // Never retain the provider body: it can contain account/order details.
        void response.body?.cancel().catch(() => {});
        throw new GatewayError(response.status >= 400 && response.status < 500 && ![408, 409].includes(response.status),
          response.status, httpFailureKind(response.status), operation, response.status);
      }
      try { return await response.json() as T; } catch { throw new GatewayError(false, 502, 'response', operation, response.status); }
    })();
    try { return await Promise.race([work, deadline]); }
    finally { if (timer) clearTimeout(timer); }
  }
  createOrder(input: { amount: number; currency: 'INR'; receipt: string; notes: Record<string, string> }) {
    return this.request<RazorpayOrder>('order_create', 'orders', { ...input, partial_payment: false });
  }
  getOrder(id: string) { return this.request<RazorpayOrder>('order_read', 'orders/' + encodeURIComponent(id)); }
  /** Authenticated, read-only probe. Do not return any order data to its caller. */
  async checkConnection(): Promise<void> {
    const result = await this.request<{ items: unknown[] }>('connection_check', 'orders?count=1');
    if (!result || !Array.isArray(result.items)) throw new GatewayError(false, 502, 'response', 'connection_check');
  }
  async findOrders(receipt: string) {
    const result = await this.request<{ items: RazorpayOrder[] }>('order_find', 'orders?' + new URLSearchParams({ receipt, count: '100' }));
    if (!result || !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new GatewayError(false, 502, 'response', 'order_find');
    return result.items.filter(item => item.receipt === receipt);
  }
  getPayment(id: string) { return this.request<RazorpayPayment>('payment_read', 'payments/' + encodeURIComponent(id)); }
  async getOrderPayments(id: string) {
    const result = await this.request<{ items: RazorpayPayment[] }>('payment_list', 'orders/' + encodeURIComponent(id) + '/payments');
    if (!result || !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new GatewayError(false, 502, 'response', 'payment_list');
    return result.items;
  }
  async getRefunds(id: string) {
    const all: RazorpayRefund[] = [];
    for (let page = 0; page < 10; page++) {
      const result = await this.request<{ items: RazorpayRefund[] }>('refund_list', 'payments/' + encodeURIComponent(id) + '/refunds?' + new URLSearchParams({ count: '100', skip: String(page * 100) }));
      if (!result || !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new GatewayError(false, 502, 'response', 'refund_list');
      all.push(...result.items);
      if (result.items.length < 100) return all;
    }
    throw new GatewayError(false, 502, 'response', 'refund_list');
  }
}
