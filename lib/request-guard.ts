import { NextResponse } from 'next/server';
import { allowBurst } from '@/lib/burst';

export function throttle(uid: string, action: string, limit: number) {
  if (allowBurst(uid, action, limit)) return null;
  return NextResponse.json({ error: 'RATE_LIMITED', message: 'Please wait one minute and check the current status.' },
    { status: 429, headers: { 'Retry-After': '60' } });
}

const reject = (status: number, error: string) => NextResponse.json({ error }, { status });

// Count bytes as they arrive, including requests without Content-Length.
export async function boundedBody(req: Request, max: number) {
  const length = req.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max))
    return reject(413, 'REQUEST_TOO_LARGE');
  if (!req.body) return reject(400, 'MISSING_BODY');
  const reader = req.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        void reader.cancel().catch(() => {});
        return reject(413, 'REQUEST_TOO_LARGE');
      }
      parts.push(new Uint8Array(value));
    }
    return new Blob(parts, { type: req.headers.get('content-type') || '' });
  } catch {
    return reject(400, 'INCOMPLETE_BODY');
  } finally {
    reader.releaseLock();
  }
}

export async function readObject(req: Request) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return reject(403, 'CROSS_SITE_REQUEST');
  const data = await boundedBody(req, 64 * 1024);
  if (data instanceof Response) return data;
  try {
    const obj = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(await data.arrayBuffer()));
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj as Record<string, unknown>;
  } catch { /* Return a stable error without echoing request content. */ }
  return reject(400, 'INVALID_JSON_OBJECT');
}
