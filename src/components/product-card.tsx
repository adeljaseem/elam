import Link from '@/components/pending-link';
import { LoadingImage, LoadingNextImage } from '@/components/loading-image';
import { palette, firstPrice, stockLabel, groupLabel, type Product } from '@/lib/catalog';
import { Icon } from './icons';
export function ProductArt({ p, large = false, loading = large ? 'eager' : 'lazy' }: { p: Product; large?: boolean; loading?: 'eager' | 'lazy' }) {
  if (p.image)
    return (
      <div className={'plate photo ' + (large ? 'plate-large' : '')}>
        <LoadingNextImage
          src={p.image.url}
          alt={p.image.alt}
          fill
          loading={loading}
          fetchPriority={large && loading === 'eager' ? 'high' : undefined}
          sizes={large ? '(max-width: 720px) 94vw, 550px' : '(max-width: 640px) 50vw, 300px'}
        />
      </div>
    );
  const colors = palette[p.art || ''] || { bg: '#fdeec8', fg: '#0f5257' };
  return (
    <div
      className={'plate ' + (large ? 'plate-large' : '')}
      style={{ backgroundColor: colors.bg, color: colors.fg }}
    >
      {p.art ? (
        <LoadingImage
          frameClassName="food-art"
          frameStyle={{ maxWidth: 'none', aspectRatio: 'auto' }}
          compact
          src={'/art/' + p.art + '.svg'}
          alt=""
          loading={loading}
          width="320"
          height="240"
        />
      ) : (
        <Icon name="jar" size={75} />
      )}
      <span className="plate-note">{p.art ? 'Ingredient illustration' : 'Photo to follow'}</span>
    </div>
  );
}
export function ProductCard({ p, open, imageLoading = 'lazy' }: { p: Product; open: boolean; imageLoading?: 'eager' | 'lazy' }) {
  const price = firstPrice(p);
  return (
    <Link href={'/pickles/' + p.handle} className="product-card">
      <ProductArt p={p} loading={imageLoading} />
      <div className="card-copy">
        <span className="category">{groupLabel(p)}</span>
        <h3>{p.name}</h3>
        <p>
          <span>{stockLabel(p, open)}</span>
          {price && (
            <strong>
              {p.variants.length > 1 ? 'From ' : ''}
              {price}
            </strong>
          )}
        </p>
      </div>
    </Link>
  );
}
