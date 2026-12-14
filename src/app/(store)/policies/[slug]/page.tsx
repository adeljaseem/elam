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
        <Link className="text-link" href="/contact">
          Contact the family
        </Link>
      </div>
    </div>
  );
}
