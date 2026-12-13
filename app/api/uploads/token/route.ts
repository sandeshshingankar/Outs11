import { NextRequest, NextResponse } from 'next/server';
import {
  createSignedMediaToken,
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import {
  readDurableMediaBytes,
  resolveDurableFileMeta,
} from '@/lib/storage-driver';

export async function GET(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const fileId = (req.nextUrl.searchParams.get('fileId') || '').trim();
  const contextId = (req.nextUrl.searchParams.get('contextId') || '').trim();
  const meta = await resolveDurableFileMeta(fileId, user.rawToken);
  if (!meta || meta.status === 'deleted') {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  }

  if (meta.visibility === 'public') {
    return NextResponse.json({ url: `/api/uploads/${fileId}` });
  }

  let allowed =
    user.isAdmin ||
    meta.ownerId === user.uid ||
    meta.authorizedUserIds.includes(user.uid);

  const checkCtx = contextId || meta.contextId || '';
  if (!allowed && checkCtx) {
    const tx = await fetchFirestoreDocAsUser('transactions', checkCtx, user.rawToken);
    if (tx && Array.isArray(tx.participantIds) && tx.participantIds.includes(user.uid)) {
      allowed = true;
    }
    if (!allowed) {
      const conv = await fetchFirestoreDocAsUser('conversations', checkCtx, user.rawToken);
      if (conv && Array.isArray(conv.participantIds) && conv.participantIds.includes(user.uid)) {
        allowed = true;
      }
    }
    if (!allowed) {
      const dispute = await fetchFirestoreDocAsUser('disputes', checkCtx, user.rawToken);
      if (
        dispute &&
        Array.isArray(dispute.participantIds) &&
        dispute.participantIds.includes(user.uid)
      ) {
        allowed = true;
      }
    }
  }

  if (!allowed) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  // Warm local cache from durable Firestore/S3 storage so subsequent <img/video> fetches succeed immediately
  await readDurableMediaBytes(meta, user.rawToken).catch(() => null);

  const tokenUid = user.isAdmin ? 'admin' : user.uid;
  const st = createSignedMediaToken(fileId, tokenUid, 30 * 60 * 1000);
  return NextResponse.json({
    url: `/api/uploads/${fileId}?st=${encodeURIComponent(st)}`,
    downloadUrl: `/api/uploads/${fileId}?st=${encodeURIComponent(st)}&download=1`,
  });
}
