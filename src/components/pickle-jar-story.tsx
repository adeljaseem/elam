'use client';

import { useEffect, useRef, useState } from 'react';
import type { PickleScene } from '@/lib/pickle-scene';
import { pickleStoryChapter, pickleStoryProgress } from '@/lib/pickle-story-progress';
import './pickle-jar-story.css';
import { editorialPhotos } from '@/lib/editorial-photos';

const chapters = [
  { title: 'A little chop.', text: 'Colour, crunch and a few familiar favourites.' },
  { title: 'A happy tumble.', text: 'Little pieces. Big personalities. All coming together.' },
  { title: 'A jarful of joy.', text: 'Something lovely to bring to the table.' },
] as const;

/** HTML-first scroll story. Three.js is fetched near the section, never in the
 * server render. Native scrolling remains in charge on touch and keyboard. */
export function PickleJarStory({
  logoUrl = '/brand/elam-heritage-logo.png',
  posterUrl = editorialPhotos.pantry.src,
  pantryHref = '#pantry',
}: { logoUrl?: string; posterUrl?: string; pantryHref?: string }) {
  const sectionRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const jumpRef = useRef<(progress: number) => void>(() => {});
  const [status, setStatus] = useState<'poster' | 'loading' | 'ready' | 'fallback'>('poster');
  const [motion, setMotion] = useState(false);
  const [chapter, setChapter] = useState<0 | 1 | 2>(2);
  const [percent, setPercent] = useState(100);

  useEffect(() => {
    const section = sectionRef.current, frame = frameRef.current;
    const stage = stageRef.current, canvas = canvasRef.current;
    if (!section || !frame || !stage || !canvas) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarse = window.matchMedia('(pointer: coarse)');
    let active = true, near = false, visible = false, permitted = false;
    let pending = false, failed = false, raf = 0;
    let scene: PickleScene | undefined;
    let pointerX = 0, pointerY = 0, lastPercent = -1, lastChapter = -1;

    function currentProgress() {
      if (!permitted) return 1;
      const top = Number.parseFloat(getComputedStyle(frame!).top) || 0;
      return pickleStoryProgress(section!.getBoundingClientRect().top, section!.offsetHeight, frame!.offsetHeight, top);
    }

    function paint() {
      raf = 0;
      if (!active || !scene || !visible || document.hidden) return;
      const progress = currentProgress();
      try { scene.render(progress, permitted ? pointerX : 0, permitted ? pointerY : 0); }
      catch { fail(); return; }
      const nextPercent = Math.round(progress * 100), nextChapter = pickleStoryChapter(progress);
      if (nextPercent !== lastPercent) { lastPercent = nextPercent; setPercent(nextPercent); }
      if (nextChapter !== lastChapter) { lastChapter = nextChapter; setChapter(nextChapter); }
      section!.style.setProperty('--jar-progress', String(progress));
    }

    function schedule() {
      if (active && !raf && visible && !document.hidden) raf = requestAnimationFrame(paint);
    }

    function fail() {
      if (failed) return;
      failed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      scene?.dispose(); scene = undefined;
      if (active) { setStatus('fallback'); setMotion(false); setChapter(2); setPercent(100); }
    }

    function resize() {
      if (!active || !scene) return;
      const rect = stage!.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      try { scene.resize(rect.width, rect.height, Math.min(window.devicePixelRatio || 1, coarse.matches ? 1.4 : 1.75)); }
      catch { fail(); return; }
      schedule();
    }

    async function initialize() {
      if (!active || pending || scene || failed || !near || !permitted) return;
      pending = true; setStatus('loading');
      try {
        const { createPickleScene } = await import('@/lib/pickle-scene');
        if (!active || !permitted) return;
        scene = createPickleScene(canvas!, { compact: coarse.matches, logoUrl, onRenderNeeded: schedule });
        resize();
        if (!scene) return;
        // First render must succeed before hiding the static poster.
        scene.render(currentProgress());
        setStatus('ready'); schedule();
      } catch { if (active) fail(); }
      finally { pending = false; }
    }

    function syncMotion() {
      permitted = !reduced.matches && document.documentElement.dataset.motion !== 'off';
      setMotion(permitted && !failed);
      if (!permitted) {
        setChapter(2); setPercent(100);
        pointerX = pointerY = 0;
        if (!scene && !failed) setStatus('poster');
      }
      void initialize();
      // A changing sticky/static layout is measured after the React commit.
      schedule();
    }

    function pointer(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || coarse.matches || !permitted) return;
      const rect = stage!.getBoundingClientRect();
      pointerX = Math.max(-1, Math.min(1, (event.clientX - rect.left) / rect.width * 2 - 1));
      pointerY = Math.max(-1, Math.min(1, (event.clientY - rect.top) / rect.height * 2 - 1));
      schedule();
    }
    function leave() { pointerX = pointerY = 0; schedule(); }
    function lost(event: Event) { event.preventDefault(); fail(); }

    const intersection = new IntersectionObserver(entries => {
      near = entries.some(entry => entry.isIntersecting);
      if (near) void initialize();
    }, { rootMargin: '450px 0px' });
    const visibility = new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) schedule();
      else if (raf) { cancelAnimationFrame(raf); raf = 0; }
    });
    const sizes = new ResizeObserver(resize);
    intersection.observe(section); visibility.observe(section); sizes.observe(stage); sizes.observe(frame);
    syncMotion();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('elam:motion-change', syncMotion);
    document.addEventListener('visibilitychange', schedule);
    reduced.addEventListener('change', syncMotion);
    stage.addEventListener('pointermove', pointer, { passive: true });
    stage.addEventListener('pointerleave', leave);
    canvas.addEventListener('webglcontextlost', lost);
    jumpRef.current = (progress: number) => {
      if (!permitted || failed) return;
      const top = Number.parseFloat(getComputedStyle(frame).top) || 0;
      const target = section.getBoundingClientRect().top + window.scrollY - top + Math.max(0, section.offsetHeight - frame.offsetHeight) * progress;
      window.scrollTo({ top: target, behavior: 'instant' });
    };
    return () => {
      active = false;
      if (raf) cancelAnimationFrame(raf);
      intersection.disconnect(); visibility.disconnect(); sizes.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', resize);
      window.removeEventListener('elam:motion-change', syncMotion);
      document.removeEventListener('visibilitychange', schedule);
      reduced.removeEventListener('change', syncMotion);
      stage.removeEventListener('pointermove', pointer);
      stage.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('webglcontextlost', lost);
      scene?.dispose(); jumpRef.current = () => {};
    };
  }, [logoUrl]);

  const scrolling = motion && status !== 'fallback';

  return (
    <section ref={sectionRef} id="jar-story" className="jar-story" data-mode={scrolling ? 'scroll' : 'still'} data-ready={status === 'ready'} data-chapter={chapter} aria-labelledby="jar-story-title">
      <div ref={frameRef} className="jar-story__frame">
        <div className="jar-story__inner">
          <div className="jar-story__copy">
            <p className="jar-story__eyebrow"><span aria-hidden="true">01 /</span> THE LITTLE JAR STORY</p>
            <h2 id="jar-story-title">Small pieces.{' '}<br />Big <em>happiness.</em></h2>
            <p className="jar-story__intro">A little colour. A little crunch.<br />A whole lot of coming together.</p>
            <ol className="jar-story__chapters" aria-label="The jar story">
              {chapters.map((item, index) => <li key={item.title} data-current={chapter === index}>
                <span className="jar-story__number" aria-hidden="true">0{index + 1}</span>
                <div><strong>{item.title}</strong><p>{item.text}</p></div>
              </li>)}
            </ol>
            <a className="jar-story__shop" href={pantryHref}>Find your favourite <span aria-hidden="true">↗</span></a>
          </div>

          <div className="jar-story__visual">
            <div className="jar-story__topline"><span>A SPOONFUL OF PLAY</span><a href={pantryHref}>Skip to the pantry <span aria-hidden="true">↓</span></a></div>
            <div ref={stageRef} className="jar-story__stage">
              <div className="jar-story__halo" aria-hidden="true" />
              {/* The poster stays visible until WebGL has drawn successfully. */}
              <img className="jar-story__poster" src={posterUrl} width={1536} height={1024} loading="lazy" alt="Traditional ceramic pickle jar surrounded by mango and spices." />
              <canvas ref={canvasRef} className="jar-story__canvas" aria-hidden="true" />
              <span className="jar-story__ingredient jar-story__ingredient--mango" aria-hidden="true">mango</span>
              <span className="jar-story__ingredient jar-story__ingredient--lemon" aria-hidden="true">a little zing</span>
              <span className="jar-story__ingredient jar-story__ingredient--carrot" aria-hidden="true">crunch!</span>
              {status === 'loading' && <p className="jar-story__loading" role="status">Preparing a little jar of joy…</p>}
            </div>
            {scrolling && status === 'ready' && <label className="jar-story__scrubber"><span className="jar-story__sr">Jar story progress</span><input type="range" min="0" max="100" step="1" value={percent} onChange={event => jumpRef.current(Number(event.target.value) / 100)} aria-valuetext={`${percent}% · ${chapters[chapter].title}`} /></label>}
          </div>
        </div>
      </div>
    </section>
  );
}
