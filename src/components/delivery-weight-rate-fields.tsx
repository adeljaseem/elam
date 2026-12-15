'use client';
import { useRef, useState } from 'react';

export type DeliveryWeightRate = { max_weight_grams: number; postage_paise: number; packing_paise: number };
type Row = { key: number; weight: string; postage: string; packing: string };

export function DeliveryWeightRateFields({ rates }: { rates: DeliveryWeightRate[] }) {
  const nextKey = useRef(Math.max(1, rates.length));
  const [rows, setRows] = useState<Row[]>(() => rates.length ? rates.map((rate, key) => ({
    key, weight: String(rate.max_weight_grams / 1000), postage: (rate.postage_paise / 100).toFixed(2),
    packing: (rate.packing_paise / 100).toFixed(2),
  })) : [{ key: 0, weight: '', postage: '', packing: '' }]);

  function change(key: number, field: 'weight' | 'postage' | 'packing', value: string) {
    setRows(current => current.map(row => row.key === key ? { ...row, [field]: value } : row));
  }

  return <div className="stack">
    {rows.map((row, index) => <fieldset className="panel stack" key={row.key}>
      <legend>Weight band {index + 1}</legend>
      <div className="fields">
        <label className="field">Up to packed weight (kg)<input name={'tier_' + index + '_max_kg'} type="number" min="0.001" max="10" step="0.001" value={row.weight} onChange={event => change(row.key, 'weight', event.target.value)} /></label>
        <label className="field">India Post charge including tax ₹<input name={'tier_' + index + '_postage'} type="number" min="0" max="10000" step="0.01" value={row.postage} onChange={event => change(row.key, 'postage', event.target.value)} /></label>
        <label className="field">Outer packing and handling ₹<input name={'tier_' + index + '_packing'} type="number" min="0" max="10000" step="0.01" value={row.packing} onChange={event => change(row.key, 'packing', event.target.value)} /></label>
      </div>
      <button type="button" className="text-button" disabled={rows.length === 1} onClick={() => setRows(current => current.filter(item => item.key !== row.key))}>Remove band {index + 1}</button>
    </fieldset>)}
    <button type="button" className="button outline" disabled={rows.length >= 20} onClick={() => {
      const key = nextKey.current++;
      setRows(current => [...current, { key, weight: '', postage: '', packing: '' }]);
    }}>Add weight band</button>
  </div>;
}
