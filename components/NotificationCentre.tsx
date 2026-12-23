'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Briefcase,
  CheckCheck,
  CreditCard,
  Info,
  LifeBuoy,
  Megaphone,
  MessageSquare,
  ReceiptText,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useFirebase } from '@/components/FirebaseProvider';
import { usePopup } from '@/components/PopupProvider';
import type { NotificationItem, NotificationType } from '@/lib/notifications';

interface NotificationCentreProps {
  onNavigate: (item: NotificationItem) => void;
}

function getIcon(type: NotificationType) {
  switch (type) {
    case 'application':
      return Briefcase;
    case 'ad':
      return Megaphone;
    case 'order':
      return ReceiptText;
    case 'payment':
      return CreditCard;
    case 'message':
      return MessageSquare;
    case 'support':
      return LifeBuoy;
    case 'verification':
      return ShieldCheck;
    default:
      return Info;
  }
}

export function NotificationCentre({ onNavigate }: NotificationCentreProps) {
  const { user, isEmailVerified } = useFirebase();
  const { toast } = usePopup();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!user || !isEmailVerified) {
      return;
    }
    const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const mapped = snap.docs.map((d) => {
          const data = d.data();
          const ts = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : 0;
          return {
            id: d.id,
            recipientId: String(data.recipientId || ''),
            actorId: String(data.actorId || ''),
            actorName: String(data.actorName || 'OUTS11'),
            type: (data.type as NotificationType) || 'system',
            title: String(data.title || 'Update'),
            body: String(data.body || ''),
            linkTab: data.linkTab ? String(data.linkTab) : undefined,
            targetCollection: data.targetCollection ? String(data.targetCollection) : undefined,
            targetId: data.targetId ? String(data.targetId) : undefined,
            conversationId: data.conversationId ? String(data.conversationId) : undefined,
            read: Boolean(data.read),
            createdAtMs: ts,
          } satisfies NotificationItem;
        });
        mapped.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setItems(mapped);
      },
      () => {
        setItems([]);
      }
    );
    return () => unsub();
  }, [user, isEmailVerified]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const visibleItems = useMemo(
    () => (user && isEmailVerified ? items : []),
    [user, isEmailVerified, items]
  );

  const unreadCount = useMemo(
    () => visibleItems.filter((i) => !i.read).length,
    [visibleItems]
  );

  const markRead = async (item: NotificationItem) => {
    if (item.read) return;
    try {
      await updateDoc(doc(db, 'notifications', item.id), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore offline toggle error
    }
  };

  const handleMarkAllRead = async () => {
    const unread = visibleItems.filter((i) => !i.read);
    if (unread.length === 0) return;
    setBusyId('all');
    try {
      const batch = writeBatch(db);
      for (const n of unread.slice(0, 40)) {
        batch.update(doc(db, 'notifications', n.id), {
          read: true,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      toast('All notifications marked read', 'info');
    } catch {
      toast('Could not update notifications right now.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setBusyId(id);
    try {
      await deleteDoc(doc(db, 'notifications', id));
      setItems((prev) => prev.filter((x) => x.id !== id));
    } catch {
      toast('Could not remove this notification.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenItem = (item: NotificationItem) => {
    void markRead(item);
    setOpen(false);
    onNavigate(item);
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        className="relative min-w-[40px] min-h-[40px] lg:min-w-[44px] lg:min-h-[44px] rounded-full bg-light-surface border border-light-outline hover:border-brand-purple grid place-items-center cursor-pointer transition-colors"
      >
        <Bell className="w-4 h-4 text-light-on-surface" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-orange text-brand-midnight font-mono font-extrabold text-[10px] grid place-items-center tabular-nums shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ duration: 0.15 }}
            role="dialog"
            aria-label="Notification Centre"
            className="fixed sm:absolute right-3 left-3 sm:left-auto sm:right-0 top-16 sm:top-auto sm:mt-2 sm:w-96 max-h-[76dvh] rounded-3xl bg-light-surface-container border-2 border-light-outline shadow-2xl z-[80] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-light-outline-variant flex items-center justify-between gap-2 bg-light-surface">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-brand-purple" aria-hidden="true" />
                <h3 className="font-headline text-sm font-extrabold">Notifications</h3>
                {unreadCount > 0 && (
                  <span className="font-mono text-[11px] font-bold text-brand-purple tabular-nums">
                    {unreadCount} new
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    disabled={busyId === 'all'}
                    onClick={() => void handleMarkAllRead()}
                    className="px-2.5 py-1.5 rounded-full bg-brand-lavender text-brand-purple-deep text-[11px] font-bold inline-flex items-center gap-1 hover:bg-brand-purple hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Mark all</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close notifications"
                  className="p-1.5 rounded-full hover:bg-light-surface-container cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-light-outline-variant">
              {!user ? (
                <div className="p-6 text-center text-xs text-light-on-surface-variant font-medium">
                  Sign in to see your application, order, payment, and chat updates.
                </div>
              ) : visibleItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-light-on-surface-variant font-medium">
                  No notifications yet. Activity from your posts, orders, and messages appears here.
                </div>
              ) : (
                visibleItems.map((n) => {
                  const Icon = getIcon(n.type);
                  return (
                    <div
                      key={n.id}
                      onClick={() => handleOpenItem(n)}
                      className={`p-3.5 flex items-start gap-3 cursor-pointer transition-colors hover:bg-brand-lavender/25 ${
                        n.read ? 'bg-light-surface-container' : 'bg-brand-lavender/40'
                      }`}
                    >
                      <span
                        className={`w-9 h-9 rounded-2xl grid place-items-center shrink-0 mt-0.5 ${
                          n.read
                            ? 'bg-light-surface text-light-on-surface-variant'
                            : 'bg-brand-purple text-white'
                        }`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-light-on-surface truncate">
                            {n.title}
                          </span>
                          {!n.read && (
                            <span
                              className="w-2 h-2 rounded-full bg-brand-orange shrink-0"
                              aria-label="Unread"
                            />
                          )}
                        </div>
                        <p className="text-xs text-light-on-surface-variant line-clamp-2 mt-0.5">
                          {n.body}
                        </p>
                        <span className="text-[10px] font-medium text-light-on-surface-variant mt-1 block">
                          {n.createdAtMs > 0
                            ? new Date(n.createdAtMs).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'Just now'}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === n.id}
                        onClick={(e) => void handleDelete(n.id, e)}
                        aria-label="Delete notification"
                        className="p-1.5 rounded-full text-light-on-surface-variant hover:text-error hover:bg-error-soft/50 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
