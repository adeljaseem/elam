export const emptyBusiness = {
  legalName: '',
  footerCredit: 'ELAM by Jannath',
  address: '',
  dispatch: '',
  supportEmail: '',
  supportPhone: '',
  supportWhatsApp: '',
  supportHours: '',
  grievance: '',
  foodLicence: '',
  delivery: '',
  returns: '',
  privacy: '',
  terms: '',
  instagram: '',
  open: false,
};
export type Business = typeof emptyBusiness;
export function readBusiness(value: unknown): Business {
  const input = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const result = { ...emptyBusiness };
  for (const key of Object.keys(result) as (keyof Business)[]) {
    if (key === 'open') result.open = input.open === true;
    else if (typeof input[key] === 'string') result[key] = (input[key] as string).trim();
  }
  return result;
}
// Informational profile completeness only; these fields do not gate ordering.
const publicBusinessFields = [
  ['legalName', 'registered business name'],
  ['address', 'registered address'],
  ['dispatch', 'dispatch town and PIN'],
  ['grievance', 'grievance contact'],
  ['foodLicence', 'food licence or registration'],
  ['delivery', 'delivery information'],
  ['returns', 'returns and refunds'],
  ['privacy', 'privacy notice'],
  ['terms', 'terms of sale'],
] as const;

export function missingBusinessFields(b: Business): string[] {
  const missing: string[] = publicBusinessFields
    .filter(([key]) => !b[key].trim())
    .map(([, label]) => label);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.supportEmail)) missing.push('valid customer care email');
  return missing;
}

export function businessComplete(b: Business) {
  return missingBusinessFields(b).length === 0;
}
