/** Customer labels are always derived from the actual pickle weight. */
export function formatPackWeight(grams: number): string {
  if (!Number.isSafeInteger(grams) || grams < 1) throw new Error('Invalid pickle weight.');
  return grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`;
}

/** Parse decimal kilograms exactly; never round a partial gram into a sellable size. */
export function parsePackWeight(value: string, unit: string): number {
  if (unit !== 'g' && unit !== 'kg') throw new Error('Choose grams or kilograms.');
  const input = value.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(input) || input.length > 30)
    throw new Error('Enter a valid pickle weight.');
  const [whole, fraction = ''] = input.split('.');
  const places = unit === 'kg' ? 3 : 0;
  if (/[^0]/.test(fraction.slice(places))) throw new Error('Use a whole number of grams.');
  const scaled = BigInt(whole || '0') * (unit === 'kg' ? 1000n : 1n)
    + BigInt(fraction.slice(0, places).padEnd(places, '0') || '0');
  if (scaled < 1n || scaled > 5000n) throw new Error('Pickle weight must be between 1 g and 5 kg.');
  return Number(scaled);
}
