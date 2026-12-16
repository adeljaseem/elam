import { business } from '@/lib/business';
import { Intro } from '@/components/info';
import Link from '@/components/pending-link';
import {
  supportChatMessage, supportEmailHref, supportPhoneLabel,
  supportTelephoneHref, supportWhatsAppHref, wholesaleChatMessage,
} from '@/lib/support';
import '@/app/support.css';
export const metadata = { title: 'Contact and support', alternates: { canonical: '/contact' } };
export default async function Contact() {
  const b = await business();
  const whatsapp = supportWhatsAppHref(b.supportWhatsApp, supportChatMessage);
  const wholesaleWhatsapp = supportWhatsAppHref(b.supportWhatsApp, wholesaleChatMessage);
  const phone = supportTelephoneHref(b.supportPhone);
  const email = supportEmailHref(b.supportEmail);
  const wholesaleEmail = supportEmailHref(b.supportEmail, 'Wholesale enquiry');
  const hasContact = Boolean(whatsapp || phone || email);
  return (
    <div className="narrow page-pad contact-page">
      <Intro
        eyebrow="Contact"
        title={
          <>
            Say <em>hello.</em>
          </>
        }
        body="A question about the pantry, your order or stocking ELAM? Get in touch with our family in Kodur."
      />
      <section className="panel prose" aria-labelledby="customer-care-title">
        {hasContact ? (
          <>
            <h2 id="customer-care-title">Let’s talk.</h2>
            <p>Ask us about a pickle, a delivery or your order. For an existing order, include your order reference so we can help.</p>
            <div className="support-actions">
              {whatsapp && (
                <a className="button" href={whatsapp} target="_blank" rel="noopener noreferrer">
                  WhatsApp us<span className="sr"> (opens in a new tab)</span>
                </a>
              )}
              {phone && <a className="button outline" href={phone}>Call {supportPhoneLabel(b.supportPhone)}</a>}
            </div>
            {email && <p><a className="text-link break" href={email}>{b.supportEmail}</a></p>}
            {b.supportHours && <p className="support-hours"><strong>Support hours</strong><br />{b.supportHours}</p>}
            {whatsapp && <p className="help">WhatsApp opens a chat with our family. We’ll reply as soon as we can.</p>}
          </>
        ) : (
          <>
            <h2 id="customer-care-title">Contact details are being updated.</h2>
            <p>You can still check an existing order using your saved private order link.</p>
          </>
        )}
        {b.grievance && (
          <>
            <h3>Grievance contact</h3>
            <p className="preserve">{b.grievance}</p>
          </>
        )}
      </section>
      <section id="wholesale" className="panel prose wholesale-box" aria-labelledby="wholesale-title">
        <h2 id="wholesale-title">A place on your shelves?</h2>
        <p>
          Tell us the varieties, quantities, delivery PIN and the date you have in mind. We’ll confirm what
          the kitchen can make and how we can send it.
        </p>
        <div className="support-actions">
          {wholesaleWhatsapp && (
            <a className="button outline" href={wholesaleWhatsapp} target="_blank" rel="noopener noreferrer">
              Ask about wholesale<span className="sr"> on WhatsApp (opens in a new tab)</span>
            </a>
          )}
          {wholesaleEmail && <a className="text-link" href={wholesaleEmail}>Email a wholesale enquiry</a>}
        </div>
      </section>
      <p className="after-copy">
        Looking for your parcel? Use your saved private order link to check its status.
        If you need help, send us your order reference. You can also read our{' '}
        <Link className="text-link" href="/delivery">
          delivery information
        </Link>
        .
      </p>
    </div>
  );
}
