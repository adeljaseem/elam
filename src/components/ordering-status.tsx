import Link from '@/components/pending-link';
import type { OrderingCheck } from '@/lib/ordering-checks';
import { RazorpayConnectionCheck } from './razorpay-connection-check';

export function OrderingStatus({ status, detailed = false }: {
  status: { open: boolean; checks: OrderingCheck[] };
  detailed?: boolean;
}) {
  const blocked = status.checks.filter(check => !check.ready);
  return <section className="admin-card stack ordering-status" aria-labelledby="ordering-status-title">
    <div className="section-heading">
      <div>
        <p className="eyebrow">Shop status</p>
        <h2 id="ordering-status-title">Online ordering is {status.open ? 'open' : 'closed'}.</h2>
        <p className="help">{status.open
          ? 'Customers can order published products with an active size and available stock.'
          : `${blocked.length} ${blocked.length === 1 ? 'setting needs' : 'settings need'} attention before customers can order.`}</p>
      </div>
      {!detailed && <Link className="button outline" href="/admin?tab=business">Manage ordering</Link>}
    </div>
    {detailed ? <ul className="order-list ordering-checks">
      {status.checks.map(check => <li key={check.id}>
        <div><strong>{check.ready ? 'Ready' : 'Action needed'} · {check.label}</strong>
          {(!check.ready || check.id === 'payment') && <p className="help">{check.help}</p>}
        </div>
        {!check.ready && check.href && <Link className="text-link" href={check.href}>Open settings</Link>}
      </li>)}
    </ul> : blocked.length > 0 && <p className="help">Check: {blocked.map(check => check.label).join(', ')}.</p>}
    {detailed && <RazorpayConnectionCheck />}
  </section>;
}
