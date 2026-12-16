import { LoadingImage } from '@/components/loading-image';
import Link from "@/components/pending-link";
import { listProducts } from "@/lib/storefront";
import { openProductKinds } from "@/lib/sales";
import { ProductCard } from "@/components/product-card";
import { Icon } from "@/components/icons";
import { ElamLogo, ElamWordmark, Pod, brand } from "@/components/brand";
import { PodBuddy } from "@/components/motion";
import { PickleJarStory } from "@/components/pickle-jar-story";

const tape = [
  "Good food",
  "Little rituals",
  "A taste of home",
  "Made in Kodur",
  "From our kitchen",
  "Pickles first",
];

export default async function Home() {
  const products = await listProducts();
  const openKinds = await openProductKinds(products);
  return (
    <div className="pl-home">
      <section className="pl-hero" aria-labelledby="home-title">
        <div className="pl-hero-bg" aria-hidden="true">
          <span className="blob b1" />
          <span className="blob b2" />
          <span className="blob b3" />
          <svg className="hero-doodle d1" viewBox="0 0 120 120">
            <path d="M20 60c10-30 30-30 40 0s30 30 40 0" />
          </svg>
        </div>
        <div className="shell pl-hero-grid">
          <div className="pl-hero-copy">
            <p className="pill-tag hero-origin">
              <Pod className="pill-pod" />A family kitchen in Kodur, Kerala
            </p>
            <div className="hero-logo">
              <ElamLogo animate decorative />
              <ElamWordmark className="hero-wordmark" title="ELAM" />
            </div>
            <h1 id="home-title">
              Good things from our{" "}
              <span className="squiggle">
                kitchen.
                <svg
                  viewBox="0 0 300 24"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path d="M4 16C40 4 70 4 100 14s60 10 96 0 66-8 100 2" />
                </svg>
              </span>
            </h1>
            <p className="pl-hero-intro">
              Homemade flavours, familiar favourites and a little more joy at
              the table. Welcome to ELAM.
            </p>
            <div className="hero-actions">
              <Link className="button pop" href="/shop">
                Explore the pantry
                <Icon name="arrow" />
              </Link>
              <Link className="button ghost" href="/story">
                Our story
              </Link>
            </div>
          </div>
          <figure className="pl-hero-art">
            <div className="hero-photo-blob">
              <LoadingImage
                fit="cover"
                frameStyle={{ position: "absolute", inset: 0, width: "100%", height: "100%", maxWidth: "none", aspectRatio: "auto" }}
                src="/editorial/kerala-table-800.webp"
                srcSet="/editorial/kerala-table-480.webp 480w, /editorial/kerala-table-800.webp 800w, /editorial/kerala-table-1200.webp 1200w"
                sizes="(max-width: 760px) 88vw, (max-width: 1400px) 42vw, 560px"
                fetchPriority="high"
                width="1200"
                height="1495"
                alt="Editorial illustration of a spoonful of pickle, curry leaves and spices on a kitchen table"
              />
            </div>
            <div className="hero-badge" aria-hidden="true">
              <svg viewBox="0 0 200 200">
                <defs>
                  <path
                    id="badge-circle"
                    d="M100 100m-74 0a74 74 0 1 1 148 0a74 74 0 1 1-148 0"
                  />
                </defs>
                <text>
                  <textPath href="#badge-circle">
                    FROM OUR KITCHEN · KODUR · KERALA ·{" "}
                  </textPath>
                </text>
              </svg>
              <PodBuddy className="badge-pod" />
            </div>
            <div className="hero-note" aria-hidden="true">
              <span>A spoonful</span>
              <span>of home.</span>
            </div>
            <figcaption>
              Illustrated kitchen scene · from the ELAM sketchbook
            </figcaption>
          </figure>
        </div>
        <svg
          className="pl-hero-wave"
          viewBox="0 0 1440 90"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0 50C160 90 320 90 480 55S800 0 960 30s320 70 480 40V90H0Z"
            fill="currentColor"
          />
        </svg>
      </section>

      <div
        className="tapes"
        aria-label="Good food, little rituals and a taste of home, made in Kodur"
      >
        <div className="tape tape-a" aria-hidden="true">
          <div className="tape-track">
            {[0, 1].map((k) => (
              <span className="tape-run" key={k}>
                {tape.map((t) => (
                  <span className="tape-item" key={t}>
                    {t}
                    <Pod className="tape-pod" tone="reversed" />
                  </span>
                ))}
              </span>
            ))}
          </div>
        </div>
        <div className="tape tape-b" aria-hidden="true">
          <div className="tape-track">
            {[0, 1].map((k) => (
              <span className="tape-run" key={k}>
                {tape.map((t) => (
                  <span className="tape-item" key={t}>
                    {t}
                  </span>
                ))}
              </span>
            ))}
          </div>
        </div>
      </div>

      <PickleJarStory />

      <section
        id="pantry"
        className="shell section home-pantry"
        aria-labelledby="pantry-title"
      >
        <div className="section-heading" data-reveal>
          <div>
            <p className="eyebrow">The family pantry</p>
            <h2 id="pantry-title">
              Meet your next <em className="hl">favourite.</em>
            </h2>
          </div>
          <div className="pantry-heading-aside">
            <p>
              Start with our pickles. Find a little something for your everyday.
            </p>
            <Link className="text-link" href="/shop">
              Explore the collection
            </Link>
          </div>
        </div>
        {products.length ? (
          <div className="product-grid">
            {products.slice(0, 4).map((p, i) => (
              <div
                className="card-wrap"
                data-reveal="pop"
                style={{ "--i": i } as React.CSSProperties}
                key={p.id}
              >
                <ProductCard p={p} open={openKinds.includes(p.kind)} />
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <h3>Something good is on its way.</h3>
            <p>Our next kitchen release will appear here.</p>
            <Link className="text-link" href="/contact">
              Say hello to the family
            </Link>
          </div>
        )}
      </section>

      <section className="home-steps" aria-labelledby="steps-title">
        <div className="shell">
          <div className="section-heading" data-reveal>
            <div>
              <p className="eyebrow">How it works</p>
              <h2 id="steps-title">
                From our kitchen <em className="hl">to your door.</em>
              </h2>
            </div>
          </div>
          <div className="steps-wrap" data-reveal>
            <svg
              className="steps-path"
              viewBox="0 0 1000 120"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M60 60C220 -10 330 130 500 60S780 -10 940 60"
                pathLength={1}
              />
            </svg>
            <ol className="steps">
              <li style={{ "--i": 0 } as React.CSSProperties}>
                <span className="step-num">1</span>
                <h3>Pick a jar.</h3>
                <p>
                  Browse the pantry and choose a size. Each variety explains how
                  it is prepared.
                </p>
              </li>
              <li style={{ "--i": 1 } as React.CSSProperties}>
                <span className="step-num">2</span>
                <h3>Made at home.</h3>
                <p>
                  Some jars come from a ready batch; others are prepared in our
                  kitchen after you order.
                </p>
              </li>
              <li style={{ "--i": 2 } as React.CSSProperties}>
                <span className="step-num">3</span>
                <h3>Posted in Kerala.</h3>
                <p>
                  Enter your Kerala postal PIN to see the postage before you
                  place an order.
                </p>
              </li>
            </ol>
          </div>
        </div>
      </section>

      <section className="home-story" aria-labelledby="home-story-title">
        <div className="shell home-story-grid">
          <div className="home-story-art" data-reveal="pop" aria-hidden="true">
            <div className="story-sun">
              <span className="orbit">
                <i />
                <i />
                <i />
              </span>
              <PodBuddy className="story-pod" />
            </div>
            <ElamLogo tone="reversed" className="story-logo" decorative />
          </div>
          <div className="home-story-copy" data-reveal>
            <p className="eyebrow">Where it all began</p>
            <h2 id="home-story-title">
              A family kitchen.
              <br />
              <em>A growing table.</em>
            </h2>
            <p>
              Our aunt was already making pickles as Jannath Food Products,
              supplying shops in Malappuram and Kottakkal. Shopkeepers kept
              calling for more, and wholesale orders grew.
            </p>
            <p>
              We wondered: why shouldn’t people in other places get to taste
              her food too? That thought became ELAM.
            </p>
            <Link className="button sun pop" href="/story">
              Get to know ELAM
              <Icon name="arrow" />
            </Link>
          </div>
        </div>
      </section>

      <section
        className="shell section home-together"
        aria-labelledby="together-title"
      >
        <div className="section-heading" data-reveal>
          <div>
            <p className="eyebrow">More than what’s in the jar</p>
            <h2 id="together-title">
              Pull up a <em className="hl">chair.</em>
            </h2>
          </div>
          <p className="together-intro">
            The kitchen, the people, and the little things in between.
          </p>
        </div>
        <div className="home-links">
          {[
            [
              "/gallery",
              "camera",
              "Behind the flavours.",
              "Kitchen moments and days at the market, shared by the family.",
              "Visit the gallery",
              brand.mango,
            ],
            [
              "/reviews",
              "heart",
              "At your table.",
              "Stories and reviews from people who have tried our food.",
              "Read the reviews",
              brand.leaf,
            ],
            [
              "/delivery",
              "post",
              "From here to you.",
              "Check delivery information and the postal PIN for your address.",
              "About delivery",
              "#FFB7A6",
            ],
          ].map(([href, icon, title, body, action, bg], i) => (
            <Link
              className="home-link"
              href={href}
              key={href}
              data-reveal="pop"
              style={{ "--i": i, "--tile": bg } as React.CSSProperties}
            >
              <span className="home-link-icon">
                <Icon name={icon} size={28} />
              </span>
              <h3>{title}</h3>
              <p>{body}</p>
              <span className="home-link-action">
                {action}
                <Icon name="arrow" />
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
