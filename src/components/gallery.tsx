'use client';
import { LoadingNextImage } from '@/components/loading-image';
import { useState } from 'react';
type Shot = { url: string; alt: string };
export function Gallery({ photos }: { photos: Shot[] }) {
  const [active, setActive] = useState(0),
    selected = photos[active] || photos[0];
  return (
    <div className="gallery">
      <div className="plate photo plate-large">
        <LoadingNextImage src={selected.url} alt={selected.alt} fill fit="contain" sizes="(max-width:690px) 93vw, 560px" loading="eager" fetchPriority="high" />
      </div>
      <a className="text-link gallery-full" href={selected.url} target="_blank" rel="noopener noreferrer">Open full-size photo</a>
      {photos.length > 1 && (
        <div className="thumbs" role="group" aria-label="Product photographs">
          {photos.map((p, i) => (
            <button
              key={p.url}
              aria-label={'View photograph ' + (i + 1) + ': ' + p.alt}
              aria-pressed={active === i}
              onClick={() => setActive(i)}
            >
              <LoadingNextImage src={p.url} width={66} height={66} sizes="66px" alt="" loading="lazy" compact />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
