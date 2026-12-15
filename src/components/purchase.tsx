'use client';
import { useState } from 'react';
import { ActionForm, Submit } from './action-form';
import { preparationLabel, rupees, type Product } from '@/lib/catalog';
import { Icon } from './icons';
export function Purchase({ p, open }: { p: Product; open: boolean }) {
  const [id, setId] = useState((p.variants.find((v) => v.available) || p.variants[0])?.id || ''),
    [qty, setQty] = useState(1);
  // A refreshed catalogue may remove the selected size while this component
  // remains mounted. Keep the selector usable and submit the visible size.
  const v = p.variants.find((x) => x.id === id) || p.variants.find((x) => x.available) || p.variants[0],
    canBuy = Boolean(open && v?.available),
    max = Math.min(v?.quantity || 1, 10),
    quantity = Math.min(qty, max);
  return (
    <div className="buy-box">
      {v && (
        <>
          <p className="detail-price">{rupees(v.price)}</p>
          <label className="field">
            Pickle weight
            <select
              value={v.id}
              onChange={(e) => {
                setId(e.target.value);
                setQty(1);
              }}
            >
              {p.variants.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.pack}
                  {x.available ? '' : ' · Unavailable'}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {!p.community && (
        <div className="preparation-note">
          <strong>{preparationLabel(p.preparation)}</strong>
          {p.leadTime && <p>Dispatch estimate · {p.leadTime}</p>}
        </div>
      )}
      <p className="stock">
        {p.community || !open
          ? 'Online ordering is not open yet.'
          : v?.available
            ? p.preparation === 'to_order'
              ? 'Preparation slots available'
              : 'In stock'
            : 'This size is sold out.'}
      </p>
      {canBuy && (
        <ActionForm action="/api/bag/add" className="buy-form">
          <input type="hidden" name="handle" value={p.handle} />
          <input type="hidden" name="variant" value={v!.id} />
          <div className="buy-row">
            <div className="stepper">
              <button
                aria-label="Decrease quantity"
                type="button"
                disabled={quantity <= 1}
                onClick={() => setQty(Math.max(1, quantity - 1))}
              >
                <Icon name="minus" size={16} />
              </button>
              <label>
                <span className="sr">Quantity</span>
                <input
                  name="quantity"
                  type="number"
                  min="1"
                  max={max}
                  value={quantity}
                  required
                  onChange={(e) => setQty(Number(e.target.value))}
                />
              </label>
              <button
                type="button"
                aria-label="Increase quantity"
                disabled={quantity >= max}
                onClick={() => setQty(Math.min(max, quantity + 1))}
              >
                <Icon name="plus" size={16} />
              </button>
            </div>
            <Submit busyText="Adding…">Add to bag</Submit>
          </div>
        </ActionForm>
      )}
      {p.community && (
        <p className="muted">
          Pack sizes, prices and food-label details will appear here when the family releases this variety.
        </p>
      )}
      {!p.community && <p className="help">Posted across Kerala where service is open. Enter your postal PIN at checkout.</p>}
    </div>
  );
}
