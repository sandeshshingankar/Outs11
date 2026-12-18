import { readObject, throttle } from '@/lib/request-guard';
import { NextRequest, NextResponse } from 'next/server';
import { computeStorageUsageSummary } from '@/lib/file-security';
import { verifyBearerFirebaseUser } from '@/lib/server-auth';
import {
  deleteDurableMediaAsset,
  listDurableFileMeta,
} from '@/lib/storage-driver';

export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  try {
    const limited = throttle(user.uid, 'cleanup', 4);
    if (limited) return limited;
    const input = await readObject(req);
    if (input instanceof Response) return input;
    const body = input as { maxAgeHours?: number };
    const maxAgeHours =
      typeof body.maxAgeHours === 'number' && body.maxAgeHours >= 0
        ? body.maxAgeHours
        : 24;
    const cutoffMs = Date.now() - maxAgeHours * 60 * 60 * 1000;

    const all = await listDurableFileMeta({
      idToken: user.rawToken,
      uid: user.uid,
      isAdmin: user.isAdmin,
    });

    let removedCount = 0;
    let reclaimedBytes = 0;

    for (const meta of all) {
      if (meta.status !== 'staging') continue;
      if (!user.isAdmin && meta.ownerId !== user.uid) continue;
      const createdMs = Date.parse(meta.createdAt);
      if (Number.isFinite(createdMs) && createdMs <= cutoffMs) {
        await deleteDurableMediaAsset({ meta, idToken: user.rawToken });
        removedCount += 1;
        reclaimedBytes += meta.sizeBytes;
      }
    }

    const refreshed = await listDurableFileMeta({
      idToken: user.rawToken,
      uid: user.uid,
      isAdmin: user.isAdmin,
    });
    const usage = await computeStorageUsageSummary(refreshed);
    return NextResponse.json({
      removedCount,
      reclaimedBytes,
      usage,
    });
  } catch {
    return NextResponse.json({ error: 'CLEANUP_FAILED' }, { status: 500 });
  }
}
