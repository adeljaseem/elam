'use client';
import { useMemo, useState } from 'react';
import { ProductCard } from './product-card';
import { available, groupLabel, type Product } from '@/lib/catalog';
import { Icon } from './icons';
export function Collection({ products, openKinds }: { products: Product[]; openKinds: string[] }) {
  const [group, setGroup] = useState('All'),
    [search, setSearch] = useState(''),
    [stock, setStock] = useState(false);
  const groups = ['All', ...new Set(products.map(groupLabel))];
  const shown = useMemo(
    () =>
      products.filter(
        (p) =>
          (group === 'All' || groupLabel(p) === group) &&
          p.name.toLowerCase().includes(search.trim().toLowerCase()) &&
          (!stock || (openKinds.includes(p.kind) && available(p))),
      ),
    [products, group, search, stock, openKinds],
  );
  return (
    <div>
      <div className="catalog-tools">
        <div className="chips" role="group" aria-label="Filter by category">
          {groups.map((g) => (
            <button key={g} className="chip" aria-pressed={group === g} onClick={() => setGroup(g)}>
              {g}
            </button>
          ))}
        </div>
        <label className="search">
          <Icon name="search" />
          <span className="sr">Search varieties</span>
          <input
            type="search"
            placeholder="Find a variety"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      <div className="result-bar">
        <span aria-live="polite">
          {shown.length} {shown.length === 1 ? 'variety' : 'varieties'}
        </span>
        {openKinds.length > 0 && (
          <label className="inline-check">
            <input type="checkbox" checked={stock} onChange={(e) => setStock(e.target.checked)} />
            In stock only
          </label>
        )}
      </div>
      {shown.length ? (
        <div className="product-grid">
          {/* The first desktop row is four cards; keep later results lazy.
              Use the displayed order so newly filtered results load promptly. */}
          {shown.map((p, index) => (
            <ProductCard key={p.id} p={p} open={openKinds.includes(p.kind)} imageLoading={index < 4 ? 'eager' : 'lazy'} />
          ))}
        </div>
      ) : (
        <div className="empty">
          <h2>{products.length ? 'No matching jars.' : 'More jars are on the way.'}</h2>
          <p>
            {products.length
              ? 'Try a different name or category.'
              : 'Return to the pantry to discover the next release.'}
          </p>
          {products.length > 0 && (
            <button
              className="button"
              onClick={() => {
                setSearch('');
                setGroup('All');
                setStock(false);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}
