import type { RazorpayOrder, RazorpayPayment, RazorpayRefund } from './protocol';

export class GatewayError extends Error {
  constructor(public retrySafe = false, public status = 503) {
    super('Payment service is temporarily unavailable. Check the status before trying to pay again.');
  }
}

/** Server-to-server calls only. Credentials are supplied by the server wrapper.
 * No mutation is automatically retried. The injected fetch is for isolated tests. */
export class RazorpayClient {
  constructor(private keyId: string, private keySecret: string, private transport: typeof fetch = fetch) {}
  private async request<T>(path: string, body?: unknown): Promise<T> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { abort.abort(); reject(new GatewayError()); }, 12_000);
    });
    const work = (async () => {
      let response: Response;
      try {
        response = await this.transport('https://api.razorpay.com/v1/' + path, {
          method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal: abort.signal,
          headers: { Authorization: 'Basic ' + Buffer.from(this.keyId + ':' + this.keySecret).toString('base64'), 'Content-Type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      } catch { throw new GatewayError(); }
      // A timeout or conflict response can describe an unresolved earlier
      // creation. Keep receipt reconciliation instead of permitting a fresh POST.
      if (!response.ok) throw new GatewayError(response.status >= 400 && response.status < 500 && ![408, 409].includes(response.status), response.status);
      try { return await response.json() as T; } catch { throw new GatewayError(); }
    })();
    try { return await Promise.race([work, deadline]); }
    finally { if (timer) clearTimeout(timer); }
  }
  createOrder(input: { amount: number; currency: 'INR'; receipt: string; notes: Record<string, string> }) {
    return this.request<RazorpayOrder>('orders', { ...input, partial_payment: false });
  }
  getOrder(id: string) { return this.request<RazorpayOrder>('orders/' + encodeURIComponent(id)); }
  async findOrders(receipt: string) {
    const result = await this.request<{ items: RazorpayOrder[] }>('orders?' + new URLSearchParams({ receipt, count: '100' }));
    if (!result || !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new GatewayError();
    return result.items.filter(item => item.receipt === receipt);
  }
  getPayment(id: string) { return this.request<RazorpayPayment>('payments/' + encodeURIComponent(id)); }
  async getOrderPayments(id: string) {
    const result = await this.request<{ items: RazorpayPayment[] }>('orders/' + encodeURIComponent(id) + '/payments');
    if (!result || !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new GatewayError();
    return result.items;
  }
  async getRefunds(id: string) {
    const all: RazorpayRefund[] = [];
    for (let page = 0; page < 10; page++) {
      const result = await this.request<{ items: RazorpayRefund[] }>('payments/' + encodeURIComponent(id) + '/refunds?' + new URLSearchParams({ count: '100', skip: String(page * 100) }));
      if (!result || !Array.isArray(result.items) || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw new GatewayError();
      all.push(...result.items);
      if (result.items.length < 100) return all;
    }
    throw new GatewayError();
  }
}
