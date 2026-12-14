export interface Photo {
  id: string;
  caption: string;
  alt: string;
  width: number;
  height: number;
}
export interface Review {
  id: string;
  display_name: string;
  product: string;
  body: string;
  stars: number;
}
export interface AdminPhoto extends Photo {
  content_hash: string;
  ready: boolean;
  published: boolean;
  revision: number;
}
export interface AdminReview extends Review {
  state: 'pending' | 'published' | 'hidden';
  revision: number;
  origin: 'invitation' | 'recorded';
  consented_on: string;
  consent_evidence: string;
}
export interface Invite {
  id: string;
  product: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
}
export const pageSize = 12;
export const reviewConsent =
  'I give ELAM permission to publish my words, display name, rating and product name on its website. I can contact ELAM to ask for removal.';
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export function pageNumber(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,4}$/.test(value)) return 1;
  return Math.min(10000, Number(value));
}
