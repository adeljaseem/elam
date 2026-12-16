import { business } from '@/lib/business';
import { Intro } from '@/components/info';
import { notFound } from 'next/navigation';
import Link from '@/components/pending-link';
const pages = {
  privacy: 'Privacy',
  returns: 'Returns and cancellations',
  terms: 'Terms of sale',
  business: 'Business details',
};
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  return {
    title: pages[slug as keyof typeof pages] || 'Policy',
    alternates: { canonical: '/policies/' + slug },
  };
}
export default async function Policy({ params }: Props) {
  const { slug } = await params;
  if (!Object.hasOwn(pages, slug)) notFound();
  const k = slug as keyof typeof pages,
    b = await business();
  return (
    <div className="narrow page-pad">
      <Intro eyebrow="Shop information" title={pages[k]} />
      <div className="prose">
        {k === 'business' ? (
          b.legalName ? (
            <dl className="facts">
              {[
                ['Business name', b.legalName],
                ['Registered address', b.address],
                ['Food licence / registration', b.foodLicence],
                ['Dispatch location', b.dispatch],
                ['Customer care', b.supportEmail],
                ['Grievance contact', b.grievance],
              ]
                .filter(([, v]) => v)
                .map(([a, v]) => (
                  <div key={a}>
                    <dt>{a}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
            </dl>
          ) : (
            <p>
              The family’s verified business and customer-care information will be published before online
              orders open.
            </p>
          )
        ) : (
          <p className="preserve">
            {b[k] ||
              'The family is preparing this policy for the online shop. The approved terms will appear here before orders open.'}
          </p>
        )}
        {k === 'privacy' && <section>
          <h2>Order messages and support</h2>
          <p>We use the contact details you provide at checkout to help with your order. When email updates are enabled, the email address and order summary are processed by our email service, Resend. Optional WhatsApp updates use Meta’s WhatsApp Business Platform and are sent only if you choose them at checkout. These updates concern your order; this choice does not subscribe you to marketing.</p>
          <p>You can stop WhatsApp updates for an order from its private order page. You can also contact ELAM about your communication preferences. A message already in progress may still arrive. Please keep your private order link to yourself: anyone with it can view the order’s status.</p>
          <p>Configured staff alerts may use Telegram, email or WhatsApp. They include the order reference, products, amount, status and a link that requires staff sign-in. Customer names, full addresses and private customer order links are kept out of staff alert messages.</p>
        </section>}
        <Link className="text-link" href="/contact">
          Contact the family
        </Link>
      </div>
    </div>
  );
}
