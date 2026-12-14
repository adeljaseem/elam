'use client';

import Image, { type ImageProps } from 'next/image';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ImgHTMLAttributes, type ReactNode } from 'react';
import { Spinner } from './loading-ui';

type Phase = 'idle' | 'loading' | 'loaded' | 'error' | 'slow';

type FeedbackProps = {
  /** Style the reserved image box separately from the image itself. */
  frameClassName?: string;
  frameStyle?: CSSProperties;
  /** Override the intrinsic ratio only where the existing design deliberately crops an image. */
  reserveAspectRatio?: CSSProperties['aspectRatio'];
  loadingText?: string;
  errorText?: string;
  compact?: boolean;
  fit?: 'contain' | 'cover';
};

export type LoadingImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt'> & FeedbackProps & {
  src: string;
  alt: string;
};

export type LoadingNextImageProps = ImageProps & FeedbackProps;

/**
 * A source-keyed instance handles cached images as well as load/error events.
 * Lazy images get a slow-load timer only once their box approaches the viewport.
 * A slow request remains live, so a later load always replaces the fallback.
 */
function useImageFeedback() {
  const image = useRef<HTMLImageElement | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Static HTML remains a normal image if JavaScript is unavailable. Starting
  // feedback after hydration also avoids spinners over transparent cached art.
  const [phase, setPhase] = useState<Phase>('idle');

  const finish = useCallback((next: 'loaded' | 'error') => {
    if (timeout.current !== null) clearTimeout(timeout.current);
    timeout.current = null;
    setPhase(next);
  }, []);

  useEffect(() => {
    const element = image.current;
    if (!element) return;
    let active = true;

    // Load can complete before hydration attaches React's event listeners.
    if (element.complete && element.currentSrc) {
      finish(element.naturalWidth > 0 ? 'loaded' : 'error');
      return;
    }
    setPhase('loading');

    const beginWait = () => {
      if (!active) return;
      if (element.complete && element.currentSrc) {
        finish(element.naturalWidth > 0 ? 'loaded' : 'error');
        return;
      }
      if (timeout.current !== null) return;
      timeout.current = setTimeout(() => {
        timeout.current = null;
        if (active) setPhase((current) => current === 'loading' ? 'slow' : current);
      }, 15000);
    };

    let observer: IntersectionObserver | undefined;
    if (element.loading === 'lazy' && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer?.disconnect();
          beginWait();
        }
      }, { rootMargin: '200px' });
      observer.observe(element);
    } else {
      beginWait();
    }

    return () => {
      active = false;
      observer?.disconnect();
      if (timeout.current !== null) clearTimeout(timeout.current);
      timeout.current = null;
    };
  }, [finish]);

  return { image, phase, finish };
}

function reservedStyle(width: number | string | undefined, height: number | string | undefined, props: FeedbackProps, fill = false): CSSProperties {
  const w = Number(width), h = Number(height);
  return {
    ...(!fill && Number.isFinite(w) && w > 0 ? { maxWidth: w } : {}),
    ...(!fill ? { aspectRatio: props.reserveAspectRatio ?? (w > 0 && h > 0 ? `${w} / ${h}` : '4 / 3') } : {}),
    ...props.frameStyle,
  };
}

function FeedbackFrame({ phase, alt, fill = false, width, height, children, ...props }: FeedbackProps & {
  phase: Phase;
  alt: string;
  fill?: boolean;
  width?: number | string;
  height?: number | string;
  children: ReactNode;
}) {
  const errorText = props.errorText || 'Photo unavailable';
  return (
    <span
      className={['image-frame', fill && 'image-frame--fill', props.compact && 'image-frame--compact', props.frameClassName].filter(Boolean).join(' ')}
      style={reservedStyle(width, height, props, fill)}
      data-image-state={phase}
      aria-busy={phase === 'loading' || phase === 'slow' ? true : undefined}
    >
      {phase !== 'idle' && phase !== 'loaded' && (
        <span
          className="image-feedback"
          role={phase === 'error' && alt ? 'img' : undefined}
          aria-label={phase === 'error' && alt ? `${errorText}: ${alt}` : undefined}
          aria-hidden={phase !== 'error' || !alt ? true : undefined}
        >
          {phase === 'loading' ? <Spinner className="image-feedback__spinner" /> : <span className="image-feedback__symbol" aria-hidden="true">{phase === 'error' ? '◌' : '…'}</span>}
          <span className="image-feedback__text">
            {phase === 'error' ? errorText : phase === 'slow' ? 'Taking a little longer…' : props.loadingText || 'Loading photo…'}
          </span>
        </span>
      )}
      {children}
    </span>
  );
}

function NativeImage({
  frameClassName, frameStyle, reserveAspectRatio, loadingText, errorText, compact, fit = 'contain',
  onLoad, onError, className, style, alt, ...props
}: LoadingImageProps) {
  const { image, phase, finish } = useImageFeedback();
  return (
    <FeedbackFrame {...{ frameClassName, frameStyle, reserveAspectRatio, loadingText, errorText, compact, alt, phase }} width={props.width} height={props.height}>
      <img
        {...props}
        ref={image}
        alt={alt}
        className={['image-frame__image', className].filter(Boolean).join(' ')}
        style={{ objectFit: fit, ...style }}
        aria-hidden={phase === 'error' ? true : props['aria-hidden']}
        onLoad={(event) => { finish(event.currentTarget.naturalWidth > 0 ? 'loaded' : 'error'); onLoad?.(event); }}
        onError={(event) => { finish('error'); onError?.(event); }}
      />
    </FeedbackFrame>
  );
}

/** Native images retain same-origin cookies and data-URI behaviour. */
export function LoadingImage(props: LoadingImageProps) {
  return <NativeImage key={JSON.stringify([props.src, props.srcSet || '', props.sizes || ''])} {...props} />;
}

function OptimizedImage({
  frameClassName, frameStyle, reserveAspectRatio, loadingText, errorText, compact, fit = 'cover',
  onLoad, onError, className, style, alt, ...props
}: LoadingNextImageProps) {
  const { image, phase, finish } = useImageFeedback();
  const staticImage = typeof props.src === 'string' ? undefined : 'default' in props.src ? props.src.default : props.src;
  return (
    <FeedbackFrame {...{ frameClassName, frameStyle, reserveAspectRatio, loadingText, errorText, compact, alt, phase }} fill={props.fill} width={props.width ?? staticImage?.width} height={props.height ?? staticImage?.height}>
      <Image
        {...props}
        ref={image}
        alt={alt}
        className={['image-frame__image', className].filter(Boolean).join(' ')}
        style={{ objectFit: fit, ...style }}
        aria-hidden={phase === 'error' ? true : props['aria-hidden']}
        onLoad={(event) => { finish(event.currentTarget.naturalWidth > 0 ? 'loaded' : 'error'); onLoad?.(event); }}
        onError={(event) => { finish('error'); onError?.(event); }}
      />
    </FeedbackFrame>
  );
}

/** Preserves Next's optimizer, local/remote allowlists, responsive sizes and fill. */
export function LoadingNextImage(props: LoadingNextImageProps) {
  const source = typeof props.src === 'string' ? props.src : ('default' in props.src ? props.src.default.src : props.src.src);
  return <OptimizedImage key={JSON.stringify([source, props.overrideSrc || '', props.sizes || ''])} {...props} />;
}
