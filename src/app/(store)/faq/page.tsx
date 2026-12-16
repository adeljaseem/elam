import { FaqList, Intro } from '@/components/info';
import Link from '@/components/pending-link';
export const metadata = { title: 'Frequently asked questions', alternates: { canonical: '/faq' } };
export default function Faq() {
  return (
    <div className="narrow page-pad">
      <Intro
        eyebrow="A little help"
        title={
          <>
            Good <em>questions.</em>
          </>
        }
      />
      <FaqList
        items={[
          [
            'Who is behind ELAM?',
            'We’re a family in Kodur, Malappuram. Our aunt makes pickles under Jannath Food Products and supplies local shops in Malappuram and Kottakkal. We started ELAM so more people could discover her food and order online. She takes care of the food; we handle the website, online orders and customer support.',
          ],
          [
            'How do I check delivery?',
            'Enter your six-digit Kerala PIN on the Delivery page. Checkout checks your address, the selected sizes and the packed parcel weight before showing your final total.',
          ],
          [
            'Do you cook every order from scratch?',
            'Some jars are ready from a freshly cooked batch. Others are cooked after you order. Check the preparation information and dispatch estimate on the variety you choose.',
          ],
          [
            'Where can I check ingredients and allergens?',
            'Read the product details and the food label. If you need an ingredient, allergy or dietary clarification, contact us before ordering.',
          ],
          [
            'Can I choose a size in grams or kilograms?',
            'Available sizes are shown by weight, such as 200 g or 1 kg. Each size has its own price and availability. Choosing a quantity of two means two packs of that selected weight.',
          ],
          [
            'Do I need an account to shop?',
            'You can browse without an account and use guest checkout when ordering is open. Save the private payment and order-status links shown for your order.',
          ],
          [
            'How is a UPI payment confirmed?',
            'Our family checks the actual credit in the business bank account before marking an order paid. Returning from your UPI app does not confirm payment. If money has left your account, do not pay again; contact us with your order reference.',
          ],
          [
            'How do I track an order?',
            'Use your saved private ELAM order-status link, or ask our family to share it with you. After dispatch, use the postal article number recorded for your order to track the parcel with India Post.',
          ],
          [
            'What happens when a pack sells out?',
            'The pack shows as unavailable. Visit its product page again when a new batch is released.',
          ],
        ]}
      />
      <p className="after-copy">
        Have another question?{' '}
        <Link className="text-link" href="/contact">
          Contact the family
        </Link>
      </p>
    </div>
  );
}
