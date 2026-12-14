import Link from '@/components/pending-link';
import { PodBuddy } from '@/components/motion';

export const metadata = { title: 'Our story from Kodur', alternates: { canonical: '/story' } };
export default function Story() {
  return (
    <article className="shell page-pad story-page" data-reveal>
      <header className="story-title">
        <p className="eyebrow">
          Our family · Kodur, Malappuram
        </p>
        <h1>
          It started
          <br />
          <em>at home.</em>
        </h1>
      </header>
      <div className="story-body">
        <figure className="story-stamp" aria-hidden="true">
          <PodBuddy />
        </figure>
        <div className="prose">
          <h2>A family kitchen. A growing table.</h2>
          <p>
            ELAM began with our mother’s homemade pickles in Kodur, in Kerala’s Malappuram district.
            Long before there was a website, our family took her jars to local markets.
          </p>
          <p>
            As demand grew, wholesale enquiries followed. We wanted to make room for the
            people who couldn’t make it to a market stall. That idea became this pantry.
          </p>
          <p>
            Pickles are where we started. ELAM leaves room for more good things from our kitchen as we grow.
            For now, explore the varieties in the pantry and get to know the family behind them.
          </p>
          <p>
            Each available product explains its preparation and sizes. Some come from a ready batch;
            others are prepared after ordering. Delivery and ordering availability are shown before you
            place an order.
          </p>
          <div className="story-actions">
            <Link href="/shop" className="button paprika">
              Explore the pantry
            </Link>
            <Link className="text-link" href="/contact#wholesale">
              Ask about wholesale
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}
