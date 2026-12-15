import { Intro } from '@/components/info';
import { DeliveryCheck } from '@/components/delivery-check';
import { business } from '@/lib/business';
import Link from '@/components/pending-link';
export const metadata = { title: 'Delivery and PIN codes', alternates: { canonical: '/delivery' } };
export default async function Delivery() {
  const b = await business();
  return (
    <div className="shell page-pad">
      <Intro
        eyebrow="Delivery"
        title={
          <>
            From Kodur
            <br />
            to <em>your table.</em>
          </>
        }
        body="Check whether your Kerala PIN is open for delivery. You’ll see delivery and packing charges and the final total before placing an order."
      />
      <div className="info-grid">
        <div className="prose">
          <h2>A little closer to home.</h2>
          <p className="preserve">
            {b.delivery || 'Our pantry is in Kodur, Malappuram. Postal delivery is available to eligible Kerala addresses where service is open. Enter your PIN to check your address.'}
          </p>
          {b.dispatch && <p>Dispatch location · {b.dispatch}</p>}
          <h3>Why do we ask for a PIN?</h3>
          <p>Your six-digit PIN helps us check the delivery area and any postal exceptions. Checkout also checks the packed weight of your order before confirming the delivery and packing charge.</p>
          <p>
            After booking the parcel, we record its postal article number. Use the tracking details shared by
            our family to follow its journey. Cooking time for made-to-order jars comes before postal transit.
          </p>
          <Link className="text-link" href="/contact">
            Delivery questions
          </Link>
        </div>
        <DeliveryCheck />
      </div>
    </div>
  );
}
