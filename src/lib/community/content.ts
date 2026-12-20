export interface Photo {
  id: string;
  caption: string;
  alt: string;
  width: number;
  height: number;
  media_kind?: 'photo' | 'video';
}
export interface Review {
  id: string;
  display_name: string;
  product: string;
  body: string;
  stars: number;
  media?: Photo[];
}
export interface AdminPhoto extends Photo {
  content_hash: string;
  review_id?: string | null;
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
export type VideoAudioMode = 'keep' | 'mute';
// Older clients omit the field and keep the original audio.
export function videoAudioMode(value: FormDataEntryValue | null): VideoAudioMode {
  if (value === null || value === 'keep') return 'keep';
  if (value === 'mute') return 'mute';
  throw Error('Select whether to keep or mute the video audio.');
}
export const videoLimit = 30 * 1024 * 1024;
export const videoPosterLimit = 1024 * 1024;
export const reviewConsent =
  'I give ELAM permission to publish my words, display name, rating and product name on its website. I can contact ELAM to ask for removal.';
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
export function pageNumber(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,4}$/.test(value)) return 1;
  return Math.min(10000, Number(value));
}
