import { NextResponse } from 'next/server';
import { orderingOpen } from '@/lib/sales';
import { eventDb } from '@/lib/supabase';

export async function GET(req: Request) {
  const pin = new URL(req.url).searchParams.get('pin') || '';
  if (!/^[1-9][0-9]{5}$/.test(pin))
    return NextResponse.json({ available: false }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  try {
    if (!(await orderingOpen())) return NextResponse.json({ available: false }, { headers: { 'Cache-Control': 'no-store' } });
    const { data, error } = await eventDb().rpc('elam_upi_postage', { p_pin: pin, p_state: 'Kerala' });
    return NextResponse.json({ available: !error && data !== null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return NextResponse.json({ available: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
}
