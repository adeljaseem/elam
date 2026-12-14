'use client';
import { useState } from 'react';
import { productHandle } from '@/lib/product-handle';

export function NewProductName() {
  const [name, setName] = useState('');
  const handle = productHandle(name);
  return <>
    <label className="field">Product name<input name="name" required maxLength={140} placeholder="Mango Pickle" value={name} onChange={(e) => setName(e.target.value)} /></label>
    {name.trim() && <p className="help" aria-live="polite">{handle ? <>Suggested address: <strong>/pickles/{handle}</strong>{' '}(we add a number if that address is taken)</> : 'Use an English letter or digit in the name for its web address.'}</p>}
  </>;
}
