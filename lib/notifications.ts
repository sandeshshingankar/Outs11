import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export type NotificationType =
  | 'application'
  | 'order'
  | 'payment'
  | 'message'
  | 'support'
  | 'verification'
  | 'ad'
  | 'system';

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  type: NotificationType;
  title: string;
  body: string;
  linkTab?: string;
  targetCollection?: string;
  targetId?: string;
  conversationId?: string;
  read: boolean;
  createdAtMs: number;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

/**
 * Emits a Firestore notification scoped cleanly to a single recipient.
 * Silently swallows non-blocking errors so primary workflow commits never fail if a notification fails.
 */
export async function emitNotification(params: {
  recipientId: string;
  actorId: string;
  actorName: string;
  type: NotificationType;
  title: string;
  body: string;
  linkTab?: string;
  targetCollection?: 'listings' | 'applications' | 'transactions' | 'conversations' | 'supportTickets' | 'adCampaigns' | 'users';
  targetId?: string;
  conversationId?: string;
}): Promise<void> {
  const recipientId = sanitizeId(params.recipientId || '');
  const actorId = sanitizeId(params.actorId || '');
  if (!recipientId || !actorId) return;

  try {
    await addDoc(collection(db, 'notifications'), {
      recipientId,
      actorId,
      actorName: (params.actorName || 'OUTS11').trim().slice(0, 80) || 'OUTS11',
      type: params.type,
      title: (params.title || 'Update').trim().slice(0, 120),
      body: (params.body || 'You have a new update.').trim().slice(0, 360),
      linkTab: (params.linkTab || '').slice(0, 60),
      targetCollection: (params.targetCollection || '').slice(0, 60),
      targetId: params.targetId ? sanitizeId(params.targetId) : '',
      conversationId: params.conversationId ? sanitizeId(params.conversationId) : '',
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking notification emission
  }
}
