'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { PodShape, brand } from './brand';
import { advanceRunner, clampRunnerPoint, isRunnerTap, runnerAllowedPath, runnerTarget, type RunnerBounds, type RunnerPoint, type RunnerPosition } from '@/lib/cardamom-runner';
import './cardamom-runner.css';

const interactive = 'a[href],button,input,textarea,select,option,label,summary,[role="button"],[role="link"],[role="slider"],[role="textbox"],[contenteditable]:not([contenteditable="false"]),[data-runner-ignore]';
const editing = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]';

/** A decorative companion: all input passes through to the real storefront. */
export function CardamomRunner() {
  const path = usePathname();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || !runnerAllowedPath(path)) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const compact = window.matchMedia('(pointer: coarse)');
    const figure = element.querySelector<SVGGElement>('.cardamom-runner__figure')!;
    const body = element.querySelector<SVGGElement>('.cardamom-runner__body')!;
    const leftLeg = element.querySelector<SVGGElement>('.cardamom-runner__leg--left')!;
    const rightLeg = element.querySelector<SVGGElement>('.cardamom-runner__leg--right')!;
    const leftArm = element.querySelector<SVGGElement>('.cardamom-runner__arm--left')!;
    const rightArm = element.querySelector<SVGGElement>('.cardamom-runner__arm--right')!;
    let mounted = true, active = false, obstruction = false;
    let frame = 0, idleTimer = 0, previousTime = 0, settleStarted = 0, phase = 0;
    let lastInput: 'mouse' | 'touch' = 'mouse', facing = 1;
    let width = 48, height = 54;
    let bounds: RunnerBounds = { left: 36, right: 36, top: 100, bottom: 100 };
    let position: RunnerPosition = { x: 0, y: 0, vx: 0, vy: 0 };
    let target: RunnerPoint = { x: 0, y: 0 };
    const touches = new Set<number>();
    let tap: { id: number; x: number; y: number; at: number; scrollX: number; scrollY: number; maximumDistance: number; primary: boolean } | null = null;

    function isEditing() {
      return document.activeElement instanceof Element && !!document.activeElement.closest(editing);
    }
    function permitted() {
      return mounted && !document.hidden && !reduced.matches && !obstruction &&
        document.documentElement.dataset.motion !== 'off' && !isEditing();
    }
    function clearIdle() { if (idleTimer) window.clearTimeout(idleTimer); idleTimer = 0; }
    function hide() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0; previousTime = 0; settleStarted = 0;
      clearIdle(); active = false; tap = null;
      position.vx = position.vy = 0;
      element!.dataset.active = 'false'; element!.dataset.running = 'false';
    }
    function updateObstruction() {
      obstruction = document.documentElement.classList.contains('menu-open') ||
        !!document.querySelector('.navigation-feedback[data-pending="true"]') ||
        Array.from(document.querySelectorAll<HTMLElement>('dialog[open],[aria-modal="true"],[role="dialog"]'))
          .some(dialog => !dialog.hidden && dialog.getClientRects().length > 0);
      if (!permitted()) hide();
    }
    function measure() {
      width = element!.offsetWidth; height = element!.offsetHeight;
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
      const viewportWidth = viewport?.width || window.innerWidth;
      const viewportHeight = viewport?.height || window.innerHeight;
      bounds = {
        left: left + width / 2 + 12,
        right: left + viewportWidth - width / 2 - 12,
        top: top + Math.max(88, height / 2 + 16),
        bottom: top + viewportHeight - height / 2 - (compact.matches ? 38 : 16),
      };
    }
    function draw(stride: number, bounce: number, lean: number) {
      element!.style.transform = `translate3d(${(position.x - width / 2).toFixed(2)}px,${(position.y - height / 2).toFixed(2)}px,0)`;
      figure.setAttribute('transform', `scale(${facing} 1)`);
      body.setAttribute('transform', `translate(0 ${(-bounce * 18).toFixed(2)}) rotate(${lean.toFixed(2)}) scale(.86)`);
      leftLeg.setAttribute('transform', `rotate(${stride.toFixed(2)} -110 225)`);
      rightLeg.setAttribute('transform', `rotate(${(-stride).toFixed(2)} 125 225)`);
      leftArm.setAttribute('transform', `rotate(${(-stride * 0.5).toFixed(2)} -225 70)`);
      rightArm.setAttribute('transform', `rotate(${(stride * 0.5).toFixed(2)} 225 60)`);
    }
    function scheduleIdle() {
      clearIdle();
      idleTimer = window.setTimeout(hide, lastInput === 'touch' ? 1800 : 3000);
    }
    function tick(time: number) {
      frame = 0;
      if (!active || !permitted()) { hide(); return; }
      const dt = previousTime ? Math.min(1 / 30, (time - previousTime) / 1000) : 1 / 60;
      previousTime = time;
      position = advanceRunner(position, target, dt, lastInput === 'touch' ? 480 : 640);
      const clamped = clampRunnerPoint(position, bounds);
      if (clamped.x !== position.x) position.vx = 0;
      if (clamped.y !== position.y) position.vy = 0;
      position.x = clamped.x; position.y = clamped.y;
      const distance = Math.hypot(target.x - position.x, target.y - position.y);
      const speed = Math.hypot(position.vx, position.vy);
      if (Math.abs(position.vx) > 5) facing = position.vx > 0 ? 1 : -1;
      if (distance < 0.65 && speed < 6) {
        if (!settleStarted) settleStarted = time;
        const settling = Math.max(0, 1 - (time - settleStarted) / 180);
        position = { ...target, vx: 0, vy: 0 };
        element!.dataset.running = 'false';
        draw(Math.sin(phase) * 16 * settling, Math.sin(settling * Math.PI) * 0.4, 0);
        if (settling <= 0) { previousTime = 0; scheduleIdle(); return; }
      } else {
        settleStarted = 0;
        element!.dataset.running = 'true';
        phase += speed * dt / 28 * Math.PI * 2;
        const energy = Math.min(1, speed / 90);
        draw(Math.sin(phase) * 28 * energy, Math.abs(Math.sin(phase)) * 0.9 * energy, Math.min(12, speed / 50));
      }
      frame = requestAnimationFrame(tick);
    }
    function chase(x: number, y: number, input: 'mouse' | 'touch') {
      if (!permitted()) { hide(); return; }
      measure(); lastInput = input;
      target = runnerTarget({ x, y }, bounds);
      clearIdle(); settleStarted = 0;
      if (!active) {
        const start = clampRunnerPoint({ x: target.x - 115, y: target.y + 65 }, bounds);
        position = { ...start, vx: 0, vy: 0 }; previousTime = 0; phase = 0;
        active = true; draw(0, 0, 0);
      }
      element!.dataset.input = input;
      element!.dataset.active = 'true';
      if (!frame) frame = requestAnimationFrame(tick);
    }
    function onMove(event: PointerEvent) {
      if (event.pointerType === 'touch') {
        if (tap?.id === event.pointerId) {
          tap.maximumDistance = Math.max(tap.maximumDistance, Math.hypot(event.clientX - tap.x, event.clientY - tap.y));
          if (tap.maximumDistance > 10) tap = null;
        }
        return;
      }
      if (!event.isPrimary || event.buttons !== 0 || event.defaultPrevented) { hide(); return; }
      if (event.target instanceof Element && event.target.closest(editing)) { hide(); return; }
      chase(event.clientX, event.clientY, 'mouse');
    }
    function onDown(event: PointerEvent) {
      const control = event.target instanceof Element && !!event.target.closest(interactive);
      if (event.pointerType !== 'touch') { if (control || event.buttons) hide(); return; }
      touches.add(event.pointerId);
      if (control || !event.isPrimary || touches.size !== 1 || event.defaultPrevented || !permitted()) { hide(); return; }
      tap = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, scrollX: window.scrollX, scrollY: window.scrollY, maximumDistance: 0, primary: event.isPrimary };
    }
    function onUp(event: PointerEvent) {
      if (event.pointerType !== 'touch') return;
      touches.delete(event.pointerId);
      const saved = tap; tap = null;
      if (!saved || saved.id !== event.pointerId || event.defaultPrevented ||
        (event.target instanceof Element && event.target.closest(interactive))) return;
      if (isRunnerTap({
        elapsedMs: event.timeStamp - saved.at,
        maximumDistance: Math.max(saved.maximumDistance, Math.hypot(event.clientX - saved.x, event.clientY - saved.y)),
        scrollChanged: saved.scrollX !== window.scrollX || saved.scrollY !== window.scrollY,
        cancelled: false, primary: saved.primary && event.isPrimary, contactsRemaining: touches.size,
      })) chase(event.clientX, event.clientY, 'touch');
    }
    function onCancel(event: PointerEvent) { touches.delete(event.pointerId); hide(); }
    // A normal touch release also emits pointerout; it must not cancel its tap.
    function onLeave(event: PointerEvent) { if (event.pointerType !== 'touch' && !event.relatedTarget) hide(); }
    function onFocus() { if (isEditing()) hide(); }
    function onKeyboard(event: KeyboardEvent) { if (event.key === 'Tab' || event.key === 'Escape') hide(); }
    function reset() { touches.clear(); hide(); }
    const attributes = new MutationObserver(updateObstruction);
    attributes.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-motion'] });
    const dialogs = new MutationObserver(updateObstruction);
    dialogs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'aria-modal', 'data-pending', 'inert', 'hidden'] });
    updateObstruction();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onCancel, { passive: true });
    window.addEventListener('pointerout', onLeave, { passive: true });
    window.addEventListener('scroll', reset, { passive: true, capture: true });
    window.addEventListener('resize', reset, { passive: true });
    window.addEventListener('blur', reset);
    window.addEventListener('elam:motion-change', updateObstruction);
    window.visualViewport?.addEventListener('resize', reset, { passive: true });
    window.visualViewport?.addEventListener('scroll', reset, { passive: true });
    document.addEventListener('visibilitychange', reset);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('keydown', onKeyboard);
    reduced.addEventListener('change', updateObstruction);
    return () => {
      mounted = false; reset(); attributes.disconnect(); dialogs.disconnect();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('pointerout', onLeave);
      window.removeEventListener('scroll', reset, true);
      window.removeEventListener('resize', reset);
      window.removeEventListener('blur', reset);
      window.removeEventListener('elam:motion-change', updateObstruction);
      window.visualViewport?.removeEventListener('resize', reset);
      window.visualViewport?.removeEventListener('scroll', reset);
      document.removeEventListener('visibilitychange', reset);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('keydown', onKeyboard);
      reduced.removeEventListener('change', updateObstruction);
    };
  }, [path]);

  if (!runnerAllowedPath(path)) return null;
  return <div ref={ref} className="cardamom-runner" data-active="false" data-running="false" data-input="mouse" aria-hidden="true">
    <svg viewBox="-500 -420 1000 1000" focusable="false" aria-hidden="true">
      <ellipse cx="0" cy="445" rx="200" ry="35" fill={brand.teal} opacity="0.14" />
      <g className="cardamom-runner__figure">
        <g className="cardamom-runner__leg cardamom-runner__leg--left"><path d="M-110 225L-145 375Q-145 405-215 405" /></g>
        <g className="cardamom-runner__leg cardamom-runner__leg--right"><path d="M125 225L155 380Q160 405 230 405" /></g>
        <g className="cardamom-runner__arm cardamom-runner__arm--left"><path d="M-225 70Q-320 130-340 40" /></g>
        <g className="cardamom-runner__arm cardamom-runner__arm--right"><path d="M225 60Q315 100 340 5" /></g>
        <g className="cardamom-runner__body" transform="scale(.86)">
          <g transform="rotate(-25)"><PodShape stroke={brand.green} fill={brand.leaf} eye={brand.teal} /></g>
        </g>
      </g>
    </svg>
  </div>;
}
