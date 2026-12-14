import { business } from '@/lib/business';
import { Intro } from '@/components/info';
import Link from '@/components/pending-link';
export const metadata = { title: 'Contact and support', alternates: { canonical: '/contact' } };
export default async function Contact() {
  const b = await business();
  return (
    <div className="narrow page-pad">
      <Intro
        eyebrow="Contact"
        title={
          <>
            Say <em>hello.</em>
          </>
        }
        body="A question about the pantry, your order or stocking ELAM? Get in touch with our family in Kodur."
      />
      <div className="panel prose">
        {b.supportEmail ? (
          <>
            <h2>Customer care</h2>
            <p>Tell us what’s on your mind. For an existing order, include your order reference.</p>
            <a className="text-link break" href={'mailto:' + b.supportEmail}>
              {b.supportEmail}
            </a>
          </>
        ) : (
          <>
            <h2>Online support is opening soon.</h2>
            <p>Our customer-care contact will appear here before online orders open.</p>
          </>
        )}
        {b.supportPhone && (
          <p>
            <a className="text-link" href={'tel:' + b.supportPhone.replace(/[^+0-9]/g, '')}>
              {b.supportPhone}
            </a>
          </p>
        )}
        {b.grievance && (
          <>
            <h3>Grievance contact</h3>
            <p className="preserve">{b.grievance}</p>
          </>
        )}
      </div>
      <section id="wholesale" className="panel prose wholesale-box">
        <h2>A place on your shelves?</h2>
        <p>
          Tell us the varieties, quantities, delivery PIN and the date you have in mind. We’ll confirm what
          the kitchen can make and how we can send it.
        </p>
        {b.supportEmail && (
          <a className="text-link" href={'mailto:' + b.supportEmail + '?subject=Wholesale%20enquiry'}>
            Send a wholesale enquiry
          </a>
        )}
      </section>
      <p className="after-copy">
        Looking for your parcel? Use your saved private order link or ask our family for it. You can also read our{' '}
        <Link className="text-link" href="/delivery">
          delivery information
        </Link>
        .
      </p>
    </div>
  );
}
