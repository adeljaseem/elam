import { EditorialPhoto } from '@/components/editorial-photo';
import Link from '@/components/pending-link';
import { listProducts } from '@/lib/storefront';
import { openProductKinds } from '@/lib/sales';
import { ProductCard } from '@/components/product-card';
import { Icon } from '@/components/icons';
import { PickleJarStory } from '@/components/pickle-jar-story';

export default async function Home() {
  const products = await listProducts();
  const openKinds = await openProductKinds(products);
  return (
    <div className="heritage-home">
      <section className="heritage-hero" aria-labelledby="home-title">
        <div className="heritage-hero-copy">
          <p className="eyebrow">From Kodur, Kerala</p>
          <h1 id="home-title">A little jar.<br />A whole lot of <em>home.</em></h1>
          <p className="heritage-intro">Kerala’s familiar flavours, made with family recipes. A little something to make your everyday meals feel like home.</p>
          <div className="hero-actions">
            <Link className="button" href="/shop">Shop the pantry <Icon name="arrow" /></Link>
            <Link className="heritage-story-link" href="/story">The story of ELAM <span aria-hidden="true">↗</span></Link>
          </div>
        </div>
        <figure className="heritage-hero-image">
          <EditorialPhoto photo="pantry" sizes="(max-width: 840px) 100vw, 56vw" fetchPriority="high" frameStyle={{position:'absolute',inset:0,width:'100%',height:'100%',maxWidth:'none',aspectRatio:'auto'}} />
          <figcaption className="heritage-image-note">A traditional Kerala bharani · Editorial imagery</figcaption>
        </figure>
      </section>
      <div className="heritage-values">
        <span>Delivery across Kerala</span>
        <Link href="/delivery"><Icon name="pin" size={18} /> Check your PIN <Icon name="arrow" size={16} /></Link>
      </div>

      <section id="pantry" className="shell section heritage-pantry" aria-labelledby="pantry-title">
        <div className="section-heading" data-reveal>
          <div><h2 id="pantry-title">The family <em>pantry.</em></h2></div>
          <div className="heritage-heading-aside"><Link className="text-link" href="/shop">View all varieties <Icon name="arrow" /></Link></div>
        </div>
        {products.length ? <div className="product-grid">{products.slice(0,4).map((p,i)=><div className="card-wrap" data-reveal style={{'--i':i} as React.CSSProperties} key={p.id}><ProductCard p={p} open={openKinds.includes(p.kind)} /></div>)}</div> : <div className="empty"><h3>Something good is on its way.</h3><p>Our next kitchen release will appear here.</p><Link className="text-link" href="/contact">Say hello to the family</Link></div>}
      </section>

      <section className="heritage-story" aria-labelledby="home-story-title">
        <figure className="heritage-story-image">
          <EditorialPhoto photo="kitchen" sizes="(max-width: 840px) 100vw, 50vw" loading="lazy" frameStyle={{position:'absolute',inset:0,width:'100%',height:'100%',maxWidth:'none',aspectRatio:'auto'}} />
          <figcaption>Traditional preparations · Editorial imagery</figcaption>
        </figure>
        <div className="heritage-story-copy" data-reveal>
          <p className="eyebrow">Our roots, our recipes</p>
          <h2 id="home-story-title">It started in<br />a family <em>kitchen.</em></h2>
          <p>Our aunt was already making pickles as Jannath Food Products, supplying shops in Malappuram and Kottakkal. Shopkeepers kept calling for more, and wholesale orders grew.</p>
          <p>We wondered: why shouldn’t people in other places get to taste her food too? That thought became ELAM.</p>
          <Link className="text-link" href="/story">Come into our kitchen <Icon name="arrow" /></Link>
        </div>
      </section>

      <section className="shell section heritage-ritual" aria-labelledby="ritual-title">
        <h2 id="ritual-title">From our kitchen <em>to your table.</em></h2>
        <div className="heritage-steps">
          <div data-reveal><Icon name="jar" size={27} /><h3>Choose your pickle</h3><p>Pick a variety and size. Each jar has its own preparation and ingredient details.</p></div>
          <div data-reveal><Icon name="bag" size={27} /><h3>Ready or made to order</h3><p>Check the product page to see how your order is prepared.</p></div>
          <div data-reveal><Icon name="pin" size={27} /><h3>Check your PIN</h3><p>Delivery and postage are confirmed at checkout. <Link href="/delivery">Check delivery.</Link></p></div>
        </div>
      </section>

      <PickleJarStory />

      <section className="shell section heritage-journal" aria-labelledby="together-title">
        <div className="section-heading" data-reveal><div><h2 id="together-title">Beyond the <em>pantry.</em></h2></div></div>
        <div className="heritage-journal-grid">
          {[
            ['/gallery','camera','The kitchen album.','Kitchen moments and days at the market, shared by the family.','Visit the gallery'],
            ['/reviews','heart','Customer stories.','Stories and reviews from people who have tried our food.','Read the reviews'],
            ['/delivery','post','Delivery information.','Everything you need to know about bringing ELAM to your door.','Explore delivery'],
          ].map(([href,icon,title,copy,action],i)=><Link className={'heritage-journal-card journal-'+i} href={href} key={href} data-reveal><Icon name={icon} size={28}/><h3>{title}</h3><p>{copy}</p><span>{action}<Icon name="arrow"/></span></Link>)}
        </div>
      </section>
    </div>
  );
}
