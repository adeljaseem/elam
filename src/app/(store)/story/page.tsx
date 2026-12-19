import Link from '@/components/pending-link';
import { EditorialPhoto } from '@/components/editorial-photo';

export const metadata = { title: 'Our story from Kodur', alternates: { canonical: '/story' } };
export default function Story() {
  return (
    <article className="shell page-pad story-page" data-reveal>
      <header className="story-title">
        <p className="eyebrow">
          Our family · Kodur, Malappuram
        </p>
        <h1>
          How did
          <br />
          <em>ELAM begin?</em>
        </h1>
      </header>
      <div className="story-body">
        <figure className="heritage-story-page-image">
          <EditorialPhoto photo="kitchen" sizes="(max-width: 840px) 94vw, 40vw" />
          <figcaption>An ode to the kitchen where good things begin.<span>Editorial imagery</span></figcaption>
        </figure>
        <div className="prose">
          <h2>From our aunt’s kitchen.</h2>
          <p>
            Before ELAM, our aunt was already making pickles in Kodur under the name Jannath Food Products.
            She supplied shops in Malappuram’s Down Hill and Up Hill, as well as Kottakkal.
          </p>
          <p>
            Shopkeepers kept calling for more. Repeat orders grew, and so did wholesale orders.
            Her food was finding its way into more homes, one local shop at a time.
          </p>
          <p>
            In our family, we’d often wondered why the people who cooked such good food for us
            hadn’t opened a restaurant. Watching our aunt’s business grow brought that thought back:
            why shouldn’t people in other places get to taste it too?
          </p>
          <p>
            That’s how ELAM began — an online home for our aunt’s pickles. She takes care of the food;
            we take care of the website, online orders and customer support. Jannath Food Products is
            the family business behind ELAM and the pickles we share.
          </p>
          <p>
            We’re starting with the food that brought us here. The hope is simple: help more people
            discover a taste we’ve always loved at home.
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
