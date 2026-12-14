'use client';
import { useState } from 'react';
import { formatPackWeight, parsePackWeight } from '@/lib/pack-weight';

export function PackWeightFields({ grams }: { grams?: number }) {
  const [unit, setUnit] = useState(grams && grams >= 1000 ? 'kg' : 'g');
  const [amount, setAmount] = useState(grams ? String(grams >= 1000 ? grams / 1000 : grams) : '');
  let label = '';
  try { label = formatPackWeight(parsePackWeight(amount, unit)); } catch { /* Show the preview once valid. */ }
  return <>
    <label className="field">Pickle weight
      <input name="net" type="number" inputMode="decimal" value={amount} required
        min={unit === 'kg' ? 0.001 : 1} max={unit === 'kg' ? 5 : 5000}
        step={unit === 'kg' ? '0.001' : '1'} placeholder={unit === 'kg' ? '1' : '200'}
        onChange={(event) => setAmount(event.target.value)} />
    </label>
    <label className="field">Weight unit
      <select name="net_unit" value={unit} onChange={(event) => {
        const next = event.target.value;
        try {
          const currentGrams = parsePackWeight(amount, unit);
          setAmount(String(next === 'kg' ? currentGrams / 1000 : currentGrams));
        } catch { /* Keep an incomplete amount so the owner can finish it. */ }
        setUnit(next);
      }}>
        <option value="g">Grams (g)</option><option value="kg">Kilograms (kg)</option>
      </select>
    </label>
    <p className="help wide" aria-live="polite">{label ? `Customers see: ${label}` : 'Enter a size such as 200 g, 1 kg or 5 kg.'}</p>
  </>;
}
