import type { ReactNode } from 'react';
import { ElamLogo } from './brand';

/** Decorative only. Callers provide a visible loading label and status region. */
export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`loading-spinner ${className}`.trim()} aria-hidden="true" />;
}

type LoadingKind = 'page' | 'shop' | 'product' | 'checkout' | 'payment' | 'tracking' | 'admin';

function Bone({ className = '' }: { className?: string }) {
  return <span className={`loading-bone ${className}`.trim()} />;
}

function HeadingSkeleton() {
  return <div className="loading-heading"><Bone className="loading-bone--eyebrow" /><Bone className="loading-bone--title" /><Bone className="loading-bone--line" /><Bone className="loading-bone--short" /></div>;
}

function PanelSkeleton({ children }: { children?: ReactNode }) {
  return <div className="loading-panel"><Bone className="loading-bone--subtitle" />{children || <><Bone className="loading-bone--line" /><Bone className="loading-bone--short" /><Bone className="loading-bone--line" /></>}</div>;
}

function ShopSkeleton() {
  return <><HeadingSkeleton /><div className="loading-filters"><Bone /><Bone /><Bone /></div><div className="loading-products">{Array.from({ length: 6 }, (_, index) => <div className="loading-product" key={index}><Bone className="loading-bone--photo" /><div><Bone className="loading-bone--eyebrow" /><Bone className="loading-bone--subtitle" /><Bone className="loading-bone--short" /></div></div>)}</div></>;
}

function ProductSkeleton() {
  return <><Bone className="loading-bone--eyebrow" /><div className="loading-detail"><Bone className="loading-bone--detail-photo" /><div><HeadingSkeleton /><div className="loading-options"><Bone /><Bone /><Bone /></div><Bone className="loading-bone--button" /><PanelSkeleton /></div></div></>;
}

function CheckoutSkeleton() {
  return <><div className="loading-steps"><Bone /><Bone /><Bone /></div><HeadingSkeleton /><PanelSkeleton /><PanelSkeleton><div className="loading-fields">{Array.from({ length: 4 }, (_, index) => <Bone className="loading-bone--field" key={index} />)}</div><Bone className="loading-bone--field loading-bone--address" /><Bone className="loading-bone--button" /></PanelSkeleton></>;
}

function PaymentSkeleton() {
  return <><div className="loading-steps"><Bone /><Bone /><Bone /></div><HeadingSkeleton /><PanelSkeleton><Bone className="loading-bone--line" /><Bone className="loading-bone--short" /><Bone className="loading-bone--button" /><Bone className="loading-bone--payment" /><Bone className="loading-bone--line" /><Bone className="loading-bone--short" /></PanelSkeleton></>;
}

function TrackingSkeleton() {
  return <><HeadingSkeleton /><PanelSkeleton><div className="loading-timeline">{Array.from({ length: 3 }, (_, index) => <div key={index}><Bone className="loading-bone--subtitle" /><Bone className="loading-bone--short" /></div>)}</div></PanelSkeleton></>;
}

function AdminSkeleton() {
  return <><HeadingSkeleton /><div className="loading-filters"><Bone /><Bone /><Bone /></div><PanelSkeleton><div className="loading-admin-rows">{Array.from({ length: 4 }, (_, index) => <div key={index}><Bone className="loading-bone--subtitle" /><Bone className="loading-bone--short" /></div>)}</div></PanelSkeleton></>;
}

/** Server-rendered route fallbacks reserve the main page geometry. No example
 * prices, payment QR codes, status claims or actionable controls are displayed. */
export function RouteLoading({ kind = 'page', label = 'Loading the next page…' }: { kind?: LoadingKind; label?: string }) {
  const width = ['checkout', 'payment', 'tracking'].includes(kind) ? 'narrow page-pad' : kind === 'admin' ? '' : 'shell page-pad';
  return (
    <section className={`route-loading route-loading--${kind} ${width}`.trim()}>
      <div className="route-loading__status">
        <span className="route-loading__mascot" aria-hidden="true"><ElamLogo decorative /></span>
        <p role="status" aria-live="polite" aria-atomic="true"><Spinner /><span>{label}</span></p>
      </div>
      <div className="route-loading__skeleton" aria-hidden="true">
        {kind === 'shop' ? <ShopSkeleton /> : kind === 'product' ? <ProductSkeleton /> : kind === 'checkout' ? <CheckoutSkeleton /> : kind === 'payment' ? <PaymentSkeleton /> : kind === 'tracking' ? <TrackingSkeleton /> : kind === 'admin' ? <AdminSkeleton /> : <><HeadingSkeleton /><PanelSkeleton /><PanelSkeleton /></>}
      </div>
    </section>
  );
}
