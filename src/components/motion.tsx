"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { PodShape, brand } from "./brand";

const MOTION_EVENT = "elam:motion-change";

function syncMotionPreference() {
  const root = document.documentElement;
  // The former site switch is gone. An old hidden localStorage value must not
  // leave animations disabled with no way to turn them back on.
  root.dataset.motionPreference = "system";
  root.dataset.motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "off" : "on";
  window.dispatchEvent(new Event(MOTION_EVENT));
}

/** Reveals also cover streamed/filter results added after the first page effect.
    Content remains visible without JavaScript or when motion is disabled. */
export function MotionObserver() {
  const path = usePathname();
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    syncMotionPreference();
    query.addEventListener("change", syncMotionPreference);
    return () => {
      query.removeEventListener("change", syncMotionPreference);
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("motion-ready");
    const observed = new WeakSet<Element>();
    const timers = new Set<number>();
    const io = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.classList.add("is-in");
        io?.unobserve(entry.target);
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 }) : null;
    function scan() {
      const items = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)"));
      if (root.dataset.motion === "off" || !io) {
        items.forEach(item => item.classList.add("is-in"));
        return;
      }
      const arriving = items.filter(item => !observed.has(item));
      if (!arriving.length) return;
      arriving.forEach(item => { observed.add(item); io!.observe(item); });
      const timeout = window.setTimeout(() => {
        arriving.forEach(item => item.classList.add("is-in"));
        timers.delete(timeout);
      }, 4000);
      timers.add(timeout);
    }
    scan();
    const changes = new MutationObserver(scan);
    changes.observe(document.body, { childList: true, subtree: true });
    window.addEventListener(MOTION_EVENT, scan);
    return () => {
      changes.disconnect();
      io?.disconnect();
      timers.forEach(timer => window.clearTimeout(timer));
      window.removeEventListener(MOTION_EVENT, scan);
    };
  }, [path]);
  return null;
}

/** The pod mascot whose eyes follow the pointer and blink now and then. Decorative. */
export function PodBuddy({
  className = "",
  tone = "colour",
}: {
  className?: string;
  tone?: "colour" | "reversed";
}) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    const eyes = svg.querySelector<SVGGElement>(".pod-eyes");
    let frame = 0;
    function look(e: PointerEvent) {
      if (document.documentElement.dataset.motion === "off") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!svg || !eyes) return;
        const r = svg.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2),
          dy = e.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) || 1,
          k = Math.min(1, d / 300) * 22;
        // The pod is drawn rotated by -30deg; counter-rotate the offset so eyes move toward the pointer.
        const a = (30 * Math.PI) / 180,
          x = (dx / d) * k,
          y = (dy / d) * k;
        eyes.style.transform = `translate(${x * Math.cos(a) - y * Math.sin(a)}px, ${x * Math.sin(a) + y * Math.cos(a)}px)`;
      });
    }
    function syncEyes() {
      cancelAnimationFrame(frame);
      if (eyes && document.documentElement.dataset.motion === "off") eyes.style.transform = "";
    }
    window.addEventListener("pointermove", look, { passive: true });
    window.addEventListener(MOTION_EVENT, syncEyes);
    return () => {
      window.removeEventListener(MOTION_EVENT, syncEyes);
      window.removeEventListener("pointermove", look);
      cancelAnimationFrame(frame);
    };
  }, []);
  const c =
    tone === "reversed"
      ? { stroke: brand.leaf, fill: brand.teal, eye: brand.cream }
      : { stroke: brand.green, fill: brand.leaf, eye: brand.teal };
  return (
    <svg
      ref={ref}
      className={"pod-buddy " + className}
      viewBox="-460 -360 960 720"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="rotate(-30)">
        <PodShape {...c} />
      </g>
    </svg>
  );
}
