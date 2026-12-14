import 'server-only';
import { NextResponse } from 'next/server';
import { siteOrigin } from './config';

import { FormError } from './form-error';
export { FormError } from './form-error';

export function requireOrigin(request: Request) {
  const origin = siteOrigin() || (process.env.NODE_ENV !== 'production' ? new URL(request.url).origin : '');
  if (!origin || request.headers.get('origin') !== origin)
    throw new FormError('Reopen the page on the shop’s own address and try again.', 403);
}
export function field(f: FormData, key: string, max = 2400): string {
  const value = f.get(key);
  if (value === null) return '';
  if (typeof value !== 'string' || value.length > max)
    throw new FormError('Check the ' + key + ' field and try again.');
  return value.trim();
}
export function integer(f: FormData, key: string, min: number, max: number) {
  const v = field(f, key, 15);
  if (!/^-?\d+$/.test(v) || Number(v) < min || Number(v) > max || !Number.isSafeInteger(Number(v)))
    throw new FormError('Enter a valid ' + key + '.');
  return Number(v);
}
export async function limitedForm(request: Request, max = 9 * 1024 * 1024) {
  const type = request.headers.get('content-type') || '';
  if (!type.startsWith('multipart/form-data') && !type.startsWith('application/x-www-form-urlencoded'))
    throw new FormError('Use the form to submit this request.', 415);
  if (Number(request.headers.get('content-length') || 0) > max)
    throw new FormError('The upload is too large.', 413);
  const bytes = await readLimited(request, max);
  try {
    return await new Response(new Uint8Array(bytes), { headers: { 'content-type': type } }).formData();
  } catch {
    throw new FormError('The form could not be read. Please try again.');
  }
}
export async function readLimited(request: Request, max: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new FormError('An empty request was received.');
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new FormError('The request is too large.', 413);
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}
export type FormReply = { message?: string; next?: string; external?: boolean; ok?: boolean; subtotal?: number; postage?: number; total?: number };
export function reply(req: Request, body: FormReply, status = 200, fallback = '/') {
  const result = { ...body, ok: status < 400 };
  const headers = { 'Cache-Control': 'private, no-store' };
  if (req.headers.get('accept')?.includes('application/json'))
    return NextResponse.json(result, { status, headers });
  const url = new URL(body.next || fallback, siteOrigin() || req.url);
  if (body.message && !body.external) url.searchParams.set('notice', body.message);
  return new NextResponse(null, { status: 303, headers: { ...headers, Location: url.href } });
}
export function failure(req: Request, error: unknown, fallback: string) {
  return reply(
    req,
    {
      message:
        error instanceof FormError
          ? error.message
          : 'The service could not complete this request. Refresh and try again.',
    },
    error instanceof FormError ? error.status : 503,
    fallback,
  );
}
