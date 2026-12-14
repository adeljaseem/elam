/** URL handles are generated once. A later display-name edit does not break shared links. */
export function productHandle(name: string) {
  return name.normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 108).replace(/-+$/g, '');
}
