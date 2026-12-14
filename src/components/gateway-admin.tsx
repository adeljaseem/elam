import { ActionForm, Submit } from './action-form';
import { ChangeId } from './admin-tools';
import { rupees } from '@/lib/catalog';
import type { PaymentOrder } from '@/lib/razorpay/server';

export function GatewayAdmin({ order }: { order: PaymentOrder }) {
  return <section className="admin-card stack">
    <h2>Razorpay payment</h2>
    {order.gateway_mode === 'test' && <p className="feedback"><strong>Test order — do not dispatch.</strong> No real payment was collected.</p>}
    <p>Mode: <strong>{order.gateway_mode}</strong> · Payment: <strong>{order.payment_status}</strong></p>
    {order.gateway_order_id && <p>Razorpay order: <code>{order.gateway_order_id}</code></p>}
    {order.gateway_payment_id && <p>Payment reference: <code>{order.gateway_payment_id}</code></p>}
    {order.gateway_refunded_paise > 0 && <p>Processed refunds: <strong>{rupees(String(order.gateway_refunded_paise / 100))}</strong></p>}
    {order.gateway_refund_pending && <p className="feedback">A refund is still being checked. Keep this order on hold.</p>}
    <ActionForm action="/api/payments/razorpay/manage">
      <input type="hidden" name="id" value={order.id}/><input type="hidden" name="action" value="sync"/>
      <Submit busyText="Checking Razorpay…">Check Razorpay status</Submit>
    </ActionForm>
    {order.payment_status === 'review' && !order.gateway_refund_pending && !order.gateway_refunded_paise &&
      ['received', 'on_hold', 'cancelled'].includes(order.stage) && <ActionForm action="/api/payments/razorpay/manage" className="stack">
        <ChangeId/><input type="hidden" name="id" value={order.id}/><input type="hidden" name="action" value="resume"/>
        <label className="check-label"><input type="checkbox" name="confirmed" required/> I agreed fulfilment with the customer and checked that the jars are available.</label>
        <Submit>Resolve review and fulfil this order</Submit>
      </ActionForm>}
    {!order.gateway_order_id && ['creating', 'uncertain'].includes(order.gateway_create_state) && order.payment_status === 'pending' &&
      <ActionForm action="/api/payments/razorpay/manage" className="stack">
        <input type="hidden" name="id" value={order.id}/><input type="hidden" name="action" value="reset"/>
        <p className="help">For an interrupted setup only: we check Razorpay for an existing order before allowing a new setup attempt. Wait at least two minutes.</p>
        <label className="check-label"><input type="checkbox" name="confirmed" required/> Check the earlier attempt and allow payment setup to be retried.</label>
        <Submit className="button outline">Recover payment setup</Submit>
      </ActionForm>}
    <p className="help">Issue refunds in the Razorpay dashboard. This website checks their processed status automatically; it does not send a second refund. Partial or pending refunds keep unshipped orders under review. Restock any inspected returns separately.</p>
    <a className="text-link" href="https://dashboard.razorpay.com/app/payments" target="_blank" rel="noopener noreferrer">Open Razorpay payments ↗</a>
  </section>;
}
