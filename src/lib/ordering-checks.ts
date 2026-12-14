import type { Business } from './business-model';
import { paymentReadiness } from './payment-config';

export type OrderingCheck = {
  id: string;
  label: string;
  ready: boolean;
  help: string;
  href?: string;
};

// Only labels and booleans leave this function. Never include environment values
// in the admin checklist or an API response.
export function checkOrdering(
  info: Business,
  env: Record<string, string | undefined>,
  setup: { siteOrigin: boolean; delivery: 'open' | 'closed' | 'unavailable'; businessAvailable?: boolean },
) {
  const checks: OrderingCheck[] = [
    {
      id: 'shop', label: 'Open ordering switch', ready: info.open,
      help: 'Tick Open ordering in Shop information below, then save.', href: '/admin?tab=business#shop-information',
    },
    {
      id: 'environment', label: 'Website ordering enabled', ready: env.ENABLE_CHECKOUT === 'true',
      help: 'Set ENABLE_CHECKOUT=true in .env.local (or your host environment), then restart the server.',
    },
    {
      // A saved ordering preference must be readable. Public profile fields are
      // optional and do not determine whether customers can place an order.
      id: 'business', label: 'Shop settings available', ready: setup.businessAvailable !== false,
      help: setup.businessAvailable === false ? 'Shop settings could not be loaded. Check the Supabase connection and the saved shop record.'
        : 'The saved ordering preference is available. Public shop details can be added later.',
      href: '/admin?tab=business#shop-information',
    },
    { id: 'payment', ...paymentReadiness(env) },
    {
      id: 'bag', label: 'Bag signing configured', ready: (env.ELAM_BAG_SECRET || '').length >= 32,
      help: 'Set ELAM_BAG_SECRET to a stable random value of at least 32 characters. Keep an existing valid value unchanged.',
    },
    {
      id: 'site', label: 'Website address configured', ready: setup.siteOrigin,
      help: 'Set SITE_URL to your HTTPS website address. For local testing use npm run dev:local.',
    },
    {
      id: 'database', label: 'Supabase settings present',
      ready: Boolean(env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SECRET_KEY),
      help: 'Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and the private SUPABASE_SECRET_KEY on the server.',
    },
    {
      id: 'delivery', label: 'Kerala delivery open', ready: setup.delivery === 'open',
      help: setup.delivery === 'unavailable'
        ? 'Delivery settings could not be loaded. Check Supabase and apply migrations 001–013 in order.'
        : 'Set your postage and maximum packed order weight in Delivery rules, then open Kerala delivery.',
      href: '/admin/delivery',
    },
  ];
  return { open: checks.every(check => check.ready), checks };
}
