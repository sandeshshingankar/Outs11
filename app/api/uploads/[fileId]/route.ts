import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_EMAIL,
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
  verifySignedMediaToken,
} from '@/lib/server-auth';
import {
  deleteDurableMediaAsset,
  readDurableMediaBytes,
  resolveDurableFileMeta,
  updateDurableFileMeta,
} from '@/lib/storage-driver';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await context.params;
  const authUser = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  const idToken = authUser?.rawToken;

  const meta = await resolveDurableFileMeta(fileId, idToken);
  if (!meta || meta.status === 'deleted') {
    return NextResponse.json({ error: 'FILE_NOT_FOUND' }, { status: 404 });
  }

  if (meta.moderationStatus === 'removed' || meta.moderationStatus === 'quarantined') {
    return NextResponse.json(
      { error: 'CONTENT_UNAVAILABLE', message: 'This media asset was removed or quarantined.' },
      { status: 403 }
    );
  }

  if (meta.visibility === 'private') {
    const st = req.nextUrl.searchParams.get('st') || '';
    const tokenPayload = st ? verifySignedMediaToken(st, fileId) : null;

    let authorized = false;
    if (authUser && authUser.emailVerified) {
      if (
        authUser.isAdmin ||
        meta.ownerId === authUser.uid ||
        meta.authorizedUserIds.includes(authUser.uid)
      ) {
        authorized = true;
      } else if (meta.contextId) {
        const tx = await fetchFirestoreDocAsUser('transactions', meta.contextId, authUser.rawToken);
        if (
          tx &&
          Array.isArray(tx.participantIds) &&
          tx.participantIds.includes(authUser.uid)
        ) {
          authorized = true;
        }
        if (!authorized) {
          const conv = await fetchFirestoreDocAsUser('conversations', meta.contextId, authUser.rawToken);
          if (
            conv &&
            Array.isArray(conv.participantIds) &&
            conv.participantIds.includes(authUser.uid)
          ) {
            authorized = true;
          }
        }
        if (!authorized) {
          const dispute = await fetchFirestoreDocAsUser('disputes', meta.contextId, authUser.rawToken);
          if (
            dispute &&
            Array.isArray(dispute.participantIds) &&
            dispute.participantIds.includes(authUser.uid)
          ) {
            authorized = true;
          }
        }
      }
    } else if (tokenPayload) {
      if (
        meta.ownerId === tokenPayload.uid ||
        meta.authorizedUserIds.includes(tokenPayload.uid) ||
        tokenPayload.uid === 'admin'
      ) {
        authorized = true;
      }
    }

    if (!authorized) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Private attachment access denied.' },
        { status: 403 }
      );
    }
  }

  const bytes = await readDurableMediaBytes(meta, idToken);
  if (!bytes) {
    return NextResponse.json({ error: 'FILE_MISSING_IN_STORAGE' }, { status: 404 });
  }

  const download = req.nextUrl.searchParams.get('download') === '1';

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': meta.mimeType,
      'Content-Length': String(bytes.length),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${encodeURIComponent(meta.originalName)}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control':
        meta.visibility === 'public'
          ? 'public, max-age=3600'
          : 'private, no-store',
    },
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const { fileId } = await context.params;
  const meta = await resolveDurableFileMeta(fileId, user.rawToken);
  if (!meta || meta.status === 'deleted') {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  }

  if (meta.ownerId !== user.uid && !user.isAdmin) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      status?: 'staging' | 'attached';
      contextId?: string;
      addAuthorizedUserIds?: string[];
      moderationStatus?: 'clean' | 'flagged' | 'removed';
    };

    if (body.moderationStatus) {
      if (!user.isAdmin && user.email.toLowerCase() !== ADMIN_EMAIL) {
        return NextResponse.json({ error: 'ADMIN_REQUIRED' }, { status: 403 });
      }
      meta.moderationStatus = body.moderationStatus;
    }

    if (body.status === 'attached' || body.status === 'staging') {
      meta.status = body.status;
    }

    if (body.contextId) {
      meta.contextId = body.contextId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 128);
    }

    if (Array.isArray(body.addAuthorizedUserIds)) {
      const cleaned = body.addAuthorizedUserIds
        .map((id) => String(id).replace(/[^a-zA-Z0-9_\-]/g, ''))
        .filter(Boolean);
      meta.authorizedUserIds = Array.from(
        new Set([...meta.authorizedUserIds, ...cleaned])
      ).slice(0, 10);
    }

    meta.updatedAt = new Date().toISOString();
    await updateDurableFileMeta({ meta, idToken: user.rawToken, isAdmin: user.isAdmin });
    return NextResponse.json({ ok: true, meta });
  } catch {
    return NextResponse.json({ error: 'INVALID_PAYLOAD' }, { status: 400 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const { fileId } = await context.params;
  const meta = await resolveDurableFileMeta(fileId, user.rawToken);
  if (!meta || meta.status === 'deleted') {
    return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  }

  if (meta.ownerId !== user.uid && !user.isAdmin) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    await deleteDurableMediaAsset({ meta, idToken: user.rawToken });
    return NextResponse.json({ ok: true, fileId });
  } catch {
    return NextResponse.json({ error: 'DELETE_FAILED' }, { status: 500 });
  }
}
