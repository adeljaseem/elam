import intake from '../data/product-intake.json';

export type JarVariant = {
  id: string;
  pack: string;
  price: string;
  available: boolean;
  quantity: number | null;
};
export type Product = {
  id: string;
  handle: string;
  name: string;
  category: string;
  kind: string;
  description: string;
  preparation: 'ready' | 'to_order' | 'unknown';
  leadTime: string;
  art: string | null;
  photos: { url: string; alt: string }[];
  image: { url: string; alt: string } | null;
  variants: JarVariant[];
  ingredients: string;
  allergens: string;
  storage: string;
  storageAfter: string;
  shelfLife: string;
  dietary: string;
  labelDetails: string;
  labelVersion: string;
  species: string;
  community: boolean;
};
export const palette: Record<string, { bg: string; fg: string }> = {
  mango: { bg: '#ffd98a', fg: '#0f5257' },
  fish: { bg: '#cfe7e4', fg: '#0f5257' },
  lemon: { bg: '#fff0a6', fg: '#0f5257' },
  garlic: { bg: '#f7e8cc', fg: '#0f5257' },
  beef: { bg: '#ffc9b9', fg: '#0f5257' },
  pineapple: { bg: '#ffe69a', fg: '#0f5257' },
  dates: { bg: '#f4d3b4', fg: '#0f5257' },
  'bitter-gourd': { bg: '#d6edbd', fg: '#0f5257' },
};
export const artKey = (handle: string) => {
  const key = handle.replace(/-pickle$/, '');
  return Object.hasOwn(palette, key) ? key : null;
};
// Confirmed public variety names are safe before there is a merchant catalogue.
// Draft commercial fields, stale prices and example data never flow into an order.
export const familyRange: Product[] = intake.products.map((p) => ({
  id: p.id,
  handle: p.handle,
  name: p.name,
  category: p.category,
  kind: p.productClass,
  description: '',
  preparation: 'unknown',
  leadTime: '',
  art: artKey(p.handle),
  image: null,
  photos: [],
  variants: [],
  ingredients: '',
  allergens: '',
  storage: '',
  storageAfter: '',
  shelfLife: '',
  dietary: '',
  labelDetails: '',
  labelVersion: '',
  species: '',
  community: true,
}));
const order = ['mango-pickle', 'fish-pickle', 'lemon-pickle', 'garlic-pickle', 'pineapple-pickle', 'beef-pickle',
  'mixed-pickle', 'lemon-dates-pickle', 'dates-pickle', 'bitter-gourd-pickle', 'kanthari-nellikka-brine', 'mango-brine'];
const rank = (handle: string) => { const index = order.indexOf(handle); return index < 0 ? order.length : index; };
familyRange.sort((a, b) => rank(a.handle) - rank(b.handle));

export function rupees(value: string) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
        maximumFractionDigits: 2,
      }).format(amount)
    : '';
}
export function preparationValue(value?: string): Product['preparation'] {
  return value === 'ready' || value === 'to_order' ? value : 'unknown';
}
export function preparationLabel(value: Product['preparation']) {
  return value === 'to_order'
    ? 'Prepared to order'
    : value === 'ready'
      ? 'Ready-made batch'
      : 'Preparation to confirm';
}
export const available = (p: Product) => p.variants.some((v) => v.available);
export function stockLabel(p: Product, shopOpen: boolean) {
  return p.community || !shopOpen
    ? 'Online soon'
    : available(p)
      ? p.preparation === 'to_order'
        ? 'Prepared to order'
        : 'In stock'
      : 'Sold out';
}
export function firstPrice(p: Product) {
  const prices = p.variants.map((v) => Number(v.price)).filter((n) => n > 0);
  return prices.length ? rupees(String(Math.min(...prices))) : '';
}
export function groupLabel(p: Product) {
  return p.category.toLowerCase() !== 'pickles'
    ? p.category
    : p.kind === 'fish' || p.kind === 'beef'
      ? 'Fish & meat'
      : p.kind === 'plant'
        ? 'Fruit & vegetable'
        : 'Pickles';
}
