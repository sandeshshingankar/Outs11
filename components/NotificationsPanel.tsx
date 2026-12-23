'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  CheckCheck,
  CreditCard,
  ListChecks,
  Megaphone,
  ReceiptText,
} from 'lucide-react';
import { formatInrFromPaise } from '@/lib/commission';
import type { AdCampaignRecord } from '@/components/AdsCampaignModal';
import type {
  ApplicationRecord,
  OpportunityItem,
  TransactionRecord,
} from '@/lib/marketplace-data';

export interface DashboardNotificationItem {
  id: string;
  category: 'task' | 'learn' | 'partner' | 'ad' | 'payment' | 'trust';
  title: string;
  detail: string;
  actionLabel: string;
  accent: string;
  target:
    | { kind: 'tx'; tx: TransactionRecord }
    | { kind: 'listing'; listing: OpportunityItem }
    | { kind: 'ad'; tab: 'ad_status' }
    | { kind: 'applications'; module: 'Tasks' | 'Learn' | 'Partner' }
    | { kind: 'profile' };
}

export function buildLiveNotifications(params: {
  userId?: string;
  studentVerificationStatus?: string;
  transactions: TransactionRecord[];
  myAds: AdCampaignRecord[];
  myApplications: ApplicationRecord[];
  myListings: OpportunityItem[];
}): DashboardNotificationItem[] {
  const {
    userId,
    studentVerificationStatus,
    transactions,
    myAds,
    myApplications,
    myListings,
  } = params;
  if (!userId) return [];

  const items: DashboardNotificationItem[] = [];

  for (const ad of myAds) {
    if (
      ad.moderationStatus === 'approved' &&
      ad.status === 'approved_unpaid' &&
      (ad.paymentStatus ?? 'unpaid') === 'unpaid'
    ) {
      items.push({
        id: `ad_pay_${ad.id}`,
        category: 'ad',
        title: `Ad approved · ${ad.title}`,
        detail: `Pay ${formatInrFromPaise(ad.totalPaise)} in Test Mode to unlock header preview.`,
        actionLabel: 'Review Ad Status',
        accent: '#FF8500',
        target: { kind: 'ad', tab: 'ad_status' },
      });
    } else if (ad.moderationStatus === 'rejected') {
      items.push({
        id: `ad_rej_${ad.id}`,
        category: 'ad',
        title: `Ad needs edits · ${ad.title}`,
        detail: ad.moderationNote || 'Moderation rejected this ad campaign.',
        actionLabel: 'Open Ads',
        accent: '#FF8500',
        target: { kind: 'ad', tab: 'ad_status' },
      });
    }
  }

  for (const tx of transactions) {
    const modAccent =
      tx.category === 'Learn'
        ? '#75D5FF'
        : tx.category === 'Partner'
          ? '#FF91C8'
          : '#D6F64A';
    const modCat =
      tx.category === 'Learn' ? 'learn' : tx.category === 'Partner' ? 'partner' : 'task';

    if (tx.state === 'Awaiting Payment' && tx.customerId === userId && tx.customerTotalPaise > 0) {
      items.push({
        id: `tx_pay_${tx.id}`,
        category: 'payment',
        title: `Payment pending · ${tx.title}`,
        detail: `Complete ${formatInrFromPaise(tx.customerTotalPaise)} checkout to start work.`,
        actionLabel: 'Review Order',
        accent: '#FF8500',
        target: { kind: 'tx', tx },
      });
    } else if (
      ['Work Submitted', 'Revision Requested', 'Disputed', 'Completed'].includes(tx.state)
    ) {
      items.push({
        id: `tx_state_${tx.id}_${tx.state}`,
        category: modCat,
        title: `${tx.state} · ${tx.title}`,
        detail: `${tx.category} order update · ${formatInrFromPaise(tx.customerTotalPaise)}`,
        actionLabel: 'Open Order',
        accent: modAccent,
        target: { kind: 'tx', tx },
      });
    }
  }

  for (const l of myListings) {
    if (l.status === 'awaiting_payment' && l.customerTotalPaise > 0) {
      const modAccent =
        l.cat === 'Learn' ? '#75D5FF' : l.cat === 'Partner' ? '#FF91C8' : '#D6F64A';
      items.push({
        id: `listing_unpaid_${l.id}`,
        category: 'payment',
        title: `Unpaid draft · ${l.title}`,
        detail: `Saved privately in Drafts. Complete ${formatInrFromPaise(l.customerTotalPaise)} checkout to publish.`,
        actionLabel: 'Open Draft',
        accent: modAccent,
        target: { kind: 'listing', listing: l },
      });
    }
  }

  for (const app of myApplications) {
    if (app.status === 'accepted' || app.status === 'rejected') {
      const modAccent =
        app.category === 'Learn'
          ? '#75D5FF'
          : app.category === 'Partner'
            ? '#FF91C8'
            : '#D6F64A';
      items.push({
        id: `app_${app.id}_${app.status}`,
        category:
          app.category === 'Learn' ? 'learn' : app.category === 'Partner' ? 'partner' : 'task',
        title: `Application ${app.status} · ${app.listingTitle}`,
        detail: `${app.category} proposal (${formatInrFromPaise(app.proposedAmountPaise)})`,
        actionLabel: 'View Application',
        accent: modAccent,
        target: { kind: 'applications', module: app.category },
      });
    }
  }

  if (studentVerificationStatus && studentVerificationStatus !== 'verified') {
    items.push({
      id: `verify_${studentVerificationStatus}`,
      category: 'trust',
      title:
        studentVerificationStatus === 'pending'
          ? 'Student ID review in progress'
          : studentVerificationStatus === 'rejected'
            ? 'Student ID needs resubmission'
            : 'Verify your Student ID',
      detail:
        studentVerificationStatus === 'pending'
          ? 'Admin review is pending for your uploaded college ID.'
          : 'Upload your college ID in Profile to unlock trusted paid tasks.',
      actionLabel: 'Open Profile',
      accent: '#EDE2FF',
      target: { kind: 'profile' },
    });
  }

  return items;
}

export function useReadNotifications(userId?: string, items: DashboardNotificationItem[] = []) {
  const storageKey = userId ? `outs11_read_notifs_${userId}` : '';
  const [readIds, setReadIds] = useState<string[]>(() => {
    if (!storageKey || typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!storageKey || typeof window === 'undefined') {
      return;
    }
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const raw = localStorage.getItem(storageKey);
        setReadIds(raw ? (JSON.parse(raw) as string[]) : []);
      } catch {
        setReadIds([]);
      }
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadCount = useMemo(
    () => items.filter((item) => !readSet.has(item.id)).length,
    [items, readSet]
  );

  const markRead = (id: string) => {
    if (!storageKey) return;
    setReadIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id].slice(-120);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const markAllRead = () => {
    if (!storageKey) return;
    const allIds = Array.from(new Set([...readIds, ...items.map((i) => i.id)])).slice(-120);
    setReadIds(allIds);
    try {
      localStorage.setItem(storageKey, JSON.stringify(allIds));
    } catch {
      // ignore
    }
  };

  return { readSet, unreadCount, markRead, markAllRead };
}

interface NotificationBellProps {
  items: DashboardNotificationItem[];
  readSet: Set<string>;
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelectNotification: (item: DashboardNotificationItem) => void;
  onViewAll: () => void;
}

export function NotificationBell({
  items,
  readSet,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onSelectNotification,
  onViewAll,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        className="relative min-w-[44px] min-h-[44px] rounded-2xl bg-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-[#191522] hover:bg-[#EDE2FF] grid place-items-center cursor-pointer transition-colors"
      >
        <Bell className="w-5 h-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1.5 rounded-full bg-[#6025E8] text-white border border-[#191522] text-[11px] font-extrabold tabular-nums grid place-items-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-3xl bg-[#FFF9EE] border-2 border-[#191522] shadow-[6px_6px_0_#191522] p-4 z-50 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-extrabold text-[#191522]">Notifications</h3>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-xs font-extrabold text-[#6025E8] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <p className="text-xs font-medium text-[#191522]/70 py-4 text-center">
              All caught up. Payment, order, and verification alerts appear here.
            </p>
          ) : (
            <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
              {items.slice(0, 5).map((item) => {
                const unread = !readSet.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onMarkRead(item.id);
                      setOpen(false);
                      onSelectNotification(item);
                    }}
                    className={`w-full text-left p-3 rounded-2xl border-2 transition-colors cursor-pointer flex flex-col gap-1 ${
                      unread
                        ? 'bg-white border-[#191522] shadow-[2px_2px_0_#6025E8]'
                        : 'bg-[#FFF9EE] border-[#191522]/20 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="px-2 py-0.5 rounded-md border border-[#191522] text-[10px] font-extrabold uppercase tracking-wider text-[#191522]"
                        style={{ backgroundColor: item.accent }}
                      >
                        {item.category}
                      </span>
                      {unread && (
                        <span className="text-[10px] font-extrabold text-[#6025E8] uppercase">
                          New
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-extrabold text-[#191522] line-clamp-1">{item.title}</p>
                    <p className="text-[11px] font-medium text-[#191522]/75 line-clamp-2">{item.detail}</p>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onViewAll();
            }}
            className="min-h-[40px] w-full rounded-2xl bg-[#6025E8] hover:bg-[#4F1CC4] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <span>Open Notifications Center</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

interface NotificationsSectionProps {
  items: DashboardNotificationItem[];
  readSet: Set<string>;
  unreadCount: number;
  isSignedIn: boolean;
  onSignIn: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onSelectNotification: (item: DashboardNotificationItem) => void;
}

export function NotificationsSection({
  items,
  readSet,
  unreadCount,
  isSignedIn,
  onSignIn,
  onMarkRead,
  onMarkAllRead,
  onSelectNotification,
}: NotificationsSectionProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const shown = filter === 'unread' ? items.filter((i) => !readSet.has(i.id)) : items;

  const iconFor = (cat: DashboardNotificationItem['category']) => {
    switch (cat) {
      case 'ad':
        return Megaphone;
      case 'payment':
        return CreditCard;
      case 'trust':
        return BadgeCheck;
      case 'task':
        return ListChecks;
      default:
        return ReceiptText;
    }
  };

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
            Notifications
          </h1>
          <p className="text-sm font-medium text-[#191522]/75">
            Live alerts for orders, payment history updates, ad approvals, and applications.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-white border-2 border-[#191522]">
            {(['all', 'unread'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                  filter === tab
                    ? 'bg-[#6025E8] text-white'
                    : 'text-[#191522]/70 hover:text-[#191522]'
                }`}
              >
                {tab === 'all' ? `All (${items.length})` : `Unread (${unreadCount})`}
              </button>
            ))}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold text-[#6025E8] hover:bg-[#EDE2FF] cursor-pointer"
            >
              Mark all read
            </button>
          )}
        </div>
      </div>

      {!isSignedIn ? (
        <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-8 text-center flex flex-col items-center gap-3">
          <p className="text-sm font-bold text-[#191522]">Sign in to view your live activity notifications.</p>
          <button
            type="button"
            onClick={onSignIn}
            className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] text-xs font-extrabold cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      ) : shown.length === 0 ? (
        <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-8 text-center text-sm font-medium text-[#191522]/70">
          {filter === 'unread' ? 'No unread notifications.' : 'No notifications yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {shown.map((item) => {
            const Icon = iconFor(item.category);
            const unread = !readSet.has(item.id);
            return (
              <div
                key={item.id}
                className={`rounded-3xl border-2 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 transition-colors ${
                  unread
                    ? 'bg-white border-[#191522] shadow-[4px_4px_0_#6025E8]'
                    : 'bg-[#FFF9EE] border-[#191522]/25'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <span
                    className="w-11 h-11 rounded-2xl border-2 border-[#191522] grid place-items-center shrink-0 text-[#191522]"
                    style={{ backgroundColor: item.accent }}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <span
                        className="px-2 py-0.5 rounded-md border border-[#191522] text-[10px] font-extrabold uppercase text-[#191522]"
                        style={{ backgroundColor: item.accent }}
                      >
                        {item.category}
                      </span>
                      {unread && (
                        <>
                          <span aria-hidden="true" className="text-[#191522]/40">·</span>
                          <span className="text-[#6025E8] font-extrabold">Unread</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-sm sm:text-base font-extrabold text-[#191522] mt-1">{item.title}</h2>
                    <p className="text-xs font-medium text-[#191522]/75 mt-0.5">{item.detail}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onMarkRead(item.id);
                    onSelectNotification(item);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#4F1CC4] shrink-0"
                >
                  <span>{item.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
