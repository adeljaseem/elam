"use client";
import Link from "@/components/pending-link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";
import { ElamLogo, ElamWordmark, brand } from "./brand";
import { PodBuddy } from "./motion";

const links = [
  ["/shop", "Shop"],
  ["/story", "Our story"],
  ["/gallery", "Gallery"],
  ["/reviews", "Reviews"],
  ["/delivery", "Delivery"],
];
export function Header({ count }: { count: number }) {
  const path = usePathname(),
    [open, setOpen] = useState(false),
    [scrolled, setScrolled] = useState(false),
    trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  useEffect(() => {
    setOpen(false);
  }, [path]);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("menu-open", open);
    const element = panel.current;
    if (!open || !element) return;
    const previous = new Map<HTMLElement, boolean>();
    // Keep the open sheet and its close button interactive; quiet its background.
    let branch: HTMLElement = element;
    while (branch.parentElement && branch !== document.body) {
      for (const sibling of Array.from(branch.parentElement.children)) {
        if (sibling !== branch && sibling instanceof HTMLElement && sibling.tagName !== "SCRIPT") {
          previous.set(sibling, sibling.inert);
          sibling.inert = true;
        }
      }
      branch = branch.parentElement;
    }
    const close = () => { setOpen(false); trigger.current?.focus(); };
    function keyboard(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key !== "Tab" || !element) return;
      const controls = Array.from(element.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),[tabindex="0"]'))
        .filter(control => control.getClientRects().length > 0 && !control.closest('[hidden]'));
      const first = controls[0], last = controls.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && (document.activeElement === first || !element.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !element.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !element?.contains(event.target)) {
        event.preventDefault(); close();
      }
    }
    const wide = window.matchMedia("(min-width: 841px)");
    const resized = () => { if (wide.matches) setOpen(false); };
    const frame = requestAnimationFrame(() => element.querySelector<HTMLElement>('#mobile-nav a')?.focus());
    document.addEventListener("keydown", keyboard);
    document.addEventListener("pointerdown", outside, true);
    wide.addEventListener("change", resized);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keyboard);
      document.removeEventListener("pointerdown", outside, true);
      wide.removeEventListener("change", resized);
      previous.forEach((inert, sibling) => { sibling.inert = inert; });
      document.documentElement.classList.remove("menu-open");
    };
  }, [open]);
  return (
    <header
      ref={panel}
      role={open ? "dialog" : undefined}
      aria-modal={open ? true : undefined}
      aria-label={open ? "Navigation menu" : undefined}
      className={
        "mast" + (scrolled ? " is-scrolled" : "") + (open ? " is-open" : "")
      }
    >
      <div className="shell mast-inner">
        <Link className="brand-home" href="/" aria-label="ELAM home">
          <ElamLogo className="brand-logo" decorative />
        </Link>
        <nav aria-label="Main" className="desktop-nav">
          {links.map(([href, name]) => (
            <Link
              key={href}
              href={href}
              aria-current={path === href ? "page" : undefined}
            >
              {name}
            </Link>
          ))}
        </nav>
        <div className="controls">
          <Link
            className="bag-link"
            href="/cart"
            aria-label={`Bag, ${count} ${count === 1 ? "item" : "items"}`}
          >
            <Icon name="bag" />
            <span className="bag-word">Bag</span>
            <span className="bag-count" key={count}>
              {count}
            </span>
          </Link>
          <button
            ref={trigger}
            className="menu-toggle"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-nav"
          >
            <span className="burger" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </button>
        </div>
      </div>
      <nav
        aria-label="Mobile"
        id="mobile-nav"
        className="mobile-nav"
        hidden={!open}
      >
        <div className="mobile-nav-links">
          {[...links, ["/faq", "Questions"], ["/contact", "Contact"]].map(
            ([href, name], i) => (
              <Link
                key={href}
                href={href}
                style={{ "--i": i } as React.CSSProperties}
                onClick={() => setOpen(false)}
                aria-current={path === href ? "page" : undefined}
              >
                {name}
                <Icon name="arrow" />
              </Link>
            ),
          )}
        </div>
        <div className="mobile-nav-foot" aria-hidden="true">
          <PodBuddy className="mobile-nav-pod" />
          <span>Made at home in Kodur, Kerala</span>
        </div>
      </nav>
    </header>
  );
}

export function Footer({
  instagram,
  credit,
}: {
  instagram: string;
  credit: string;
}) {
  return (
    <footer className="footer">
      <svg
        className="footer-wave"
        viewBox="0 0 1440 80"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M0 40C120 10 240 10 360 40S600 70 720 40 960 10 1080 40 1320 70 1440 40V80H0Z"
          fill="currentColor"
        />
      </svg>
      <div className="footer-peek" aria-hidden="true">
        <PodBuddy tone="reversed" />
      </div>
      <div className="shell">
        <div className="foot-top">
          <div className="footer-brand">
            <Link href="/" aria-label="ELAM home" className="footer-logo">
              <ElamLogo tone="reversed" decorative />
              <ElamWordmark
                color={brand.cream}
                className="footer-wordmark"
                title="ELAM"
              />
            </Link>
            <p className="footer-signoff">
              Good things.
              <br />
              From our kitchen.
            </p>
            <p>Made at home in Kodur, Malappuram, Kerala.</p>
          </div>
          <div className="foot-links">
            <div>
              <strong>Explore</strong>
              <Link href="/shop">Shop the pantry</Link>
              <Link href="/story">Our story</Link>
              <Link href="/gallery">Gallery</Link>
              <Link href="/reviews">Reviews</Link>
              {/^https:\/\/(www\.)?instagram\.com\//.test(instagram) && (
                <a href={instagram} rel="me">
                  Instagram
                </a>
              )}
            </div>
            <div>
              <strong>Here to help</strong>
              <Link href="/delivery">Delivery</Link>
              <Link href="/faq">Questions</Link>
              <Link href="/contact">Contact</Link>
            </div>
          </div>
        </div>
        <div className="foot-base">
          <span>
            {credit && (
              <>
                {credit} <span aria-hidden="true">· </span>
              </>
            )}
            © {new Date().getFullYear()}
          </span>
          <nav aria-label="Policies">
            <Link href="/policies/privacy">Privacy</Link>
            <Link href="/policies/returns">Returns</Link>
            <Link href="/policies/terms">Terms</Link>
            <Link href="/policies/business">Business details</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
