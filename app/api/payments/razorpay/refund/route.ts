import { NextResponse } from 'next/server';

const disabled = () =>
  NextResponse.json(
    { error: 'PAYMENTS_UNAVAILABLE', message: 'Payments are temporarily unavailable.' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } }
  );

export const POST = disabled;
export const GET = disabled;
