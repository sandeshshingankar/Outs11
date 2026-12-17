'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  HardDrive,
  Loader2,
  Megaphone,
  RefreshCw,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useFirebase } from '@/components/FirebaseProvider';
import { BrandLogo } from '@/components/BrandLogo';
import { AttachmentGallery } from '@/components/AttachmentGallery';
import { formatInrFromPaise } from '@/lib/commission';
import { formatBytes, UploadedAttachment } from '@/lib/media-client';
import { TransactionRecord } from '@/lib/marketplace-data';
import { AdCampaignRecord } from '@/components/AdsCampaignModal';

type AdminTab =
  | 'overview'
  | 'users'
  | 'ads'
  | 'listings'
  | 'transactions'
  | 'disputes'
  | 'reports'
  | 'media'
  | 'audit';

interface AdminUserRow {
  uid: string;
  fullName: string;
  email?: string;
  collegeName?: string;
  collegeEmail?: string;
  collegeIdFileId?: string;
  studentVerificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  role: 'student' | 'admin';
  isSuspended: boolean;
}

interface AdminListingRow {
  id: string;
  title: string;
  category: string;
  ownerName: string;
  status: string;
  moderationStatus: string;
  baseAmountPaise: number;
}

interface AdminDisputeRow {
  id: string;
  transactionId: string;
  raisedByName: string;
  category: string;
  description: string;
  status: string;
  evidenceAttachments: UploadedAttachment[];
}

interface AdminReportRow {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string;
  status: string;
}

interface AdminFeedbackRow {
  id: string;
  category: string;
  message: string;
  sourceContext?: string;
  status: string;
  attachments?: UploadedAttachment[];
}

interface AdminMediaRow {
  fileId: string;
  ownerId: string;
  ownerName: string;
  module: string;
  originalName: string;
  kind: string;
  sizeBytes: number;
  visibility: 'public' | 'private';
  moderationStatus: string;
  status: string;
  scanSummary: string;
}

interface StorageUsageSummary {
  totalActiveFiles: number;
  totalActiveBytes: number;
  totalQuarantinedFiles: number;
  totalStagingFiles: number;
  byModuleBytes: Record<string, number>;
}

interface AuditLogRow {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  note?: string;
}

export default function AdminConsolePage() {
  const { user, authReady, isAdmin, signInGoogle } = useFirebase();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [ads, setAds] = useState<AdCampaignRecord[]>([]);
  const [listings, setListings] = useState<AdminListingRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [disputes, setDisputes] = useState<AdminDisputeRow[]>([]);
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [feedbacks, setFeedbacks] = useState<AdminFeedbackRow[]>([]);
  const [mediaFiles, setMediaFiles] = useState<AdminMediaRow[]>([]);
  const [storageUsage, setStorageUsage] = useState<StorageUsageSummary | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const writeAudit = useCallback(
    async (action: string, targetType: string, targetId: string, note?: string) => {
      if (!user) return;
      try {
        await addDoc(collection(db, 'auditLogs'), {
          actorId: user.uid,
          actorEmail: user.email || 'admin@outs11.app',
          action: action.slice(0, 80),
          targetType: targetType.slice(0, 40),
          targetId: targetId.slice(0, 128),
          ...(note ? { note: note.slice(0, 400) } : {}),
          createdAt: serverTimestamp(),
        });
      } catch {
        // non-blocking
      }
    },
    [user]
  );

  const loadAdminData = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoading(true);
    try {
      const [uSnap, aSnap, lSnap, tSnap, dSnap, rSnap, fSnap, logSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'adCampaigns'), limit(60))),
        getDocs(query(collection(db, 'listings'), limit(100))),
        getDocs(query(collection(db, 'transactions'), limit(100))),
        getDocs(query(collection(db, 'disputes'), limit(60))),
        getDocs(query(collection(db, 'reports'), limit(60))),
        getDocs(query(collection(db, 'feedback'), limit(60))),
        getDocs(query(collection(db, 'auditLogs'), limit(80))),
      ]);

      setUsers(
        uSnap.docs.map((d) => ({
          uid: d.id,
          ...(d.data() as Omit<AdminUserRow, 'uid'>),
        }))
      );
      setAds(aSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdCampaignRecord, 'id'>) })));
      setListings(
        lSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            title: x.title || 'Listing',
            category: x.category || 'Tasks',
            ownerName: x.ownerName || 'Student',
            status: x.status || 'open',
            moderationStatus: x.moderationStatus || 'approved',
            baseAmountPaise: Number(x.baseAmountPaise || 0),
          };
        })
      );
      setTransactions(
        tSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionRecord, 'id'>) }))
      );
      setDisputes(
        dSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminDisputeRow, 'id'>) }))
      );
      setReports(
        rSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminReportRow, 'id'>) }))
      );
      setFeedbacks(
        fSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminFeedbackRow, 'id'>) }))
      );
      setAuditLogs(
        logSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogRow, 'id'>) }))
      );

      const idToken = await user.getIdToken();
      const mediaRes = await fetch('/api/uploads?scope=admin', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (mediaRes.ok) {
        const mediaJson = (await mediaRes.json()) as {
          usage?: StorageUsageSummary;
          files?: AdminMediaRow[];
        };
        if (mediaJson.usage) setStorageUsage(mediaJson.usage);
        if (mediaJson.files) setMediaFiles(mediaJson.files);
      }
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    if (!authReady || !isAdmin) return;
    const t = setTimeout(() => {
      void loadAdminData();
    }, 0);
    return () => clearTimeout(t);
  }, [authReady, isAdmin, loadAdminData]);

  const handleOpenPrivateFile = async (fileId: string) => {
    if (!user) return;
    const token = await user.getIdToken();
    const res = await fetch(`/api/uploads/token?fileId=${encodeURIComponent(fileId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { url?: string };
    if (data.url) {
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } else {
      setStatusMsg('Could not generate signed link for file.');
    }
  };

  const handleVerifyStudent = async (
    uid: string,
    nextStatus: 'verified' | 'rejected'
  ) => {
    await updateDoc(doc(db, 'users', uid), {
      studentVerificationStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAudit('student_verification', 'user', uid, `Marked ${nextStatus}`);
    setStatusMsg(`Student ${uid} verification marked ${nextStatus}.`);
    void loadAdminData();
  };

  const handleToggleSuspend = async (u: AdminUserRow) => {
    const nextSuspended = !u.isSuspended;
    await updateDoc(doc(db, 'users', u.uid), {
      isSuspended: nextSuspended,
      updatedAt: serverTimestamp(),
    });
    await writeAudit(
      nextSuspended ? 'suspend_user' : 'unsuspend_user',
      'user',
      u.uid
    );
    setStatusMsg(`User ${u.fullName} ${nextSuspended ? 'suspended' : 'reactivated'}.`);
    void loadAdminData();
  };

  const handleModerateAd = async (
    adId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => {
    const targetAd = ads.find((a) => a.id === adId);
    const isPaid =
      targetAd?.paymentStatus === 'verified' ||
      targetAd?.paymentStatus === 'dev_mock_paid' ||
      targetAd?.paymentStatus === 'sandbox_paid';
    const isTestAd = targetAd?.paymentMode === 'razorpay_test';
    const nextStatus =
      decision === 'approved'
        ? isPaid
          ? isTestAd
            ? 'paused'
            : 'active'
          : 'approved_unpaid'
        : 'rejected';

    await updateDoc(doc(db, 'adCampaigns', adId), {
      moderationStatus: decision,
      status: nextStatus,
      ...(note ? { moderationNote: note.slice(0, 300) } : {}),
      updatedAt: serverTimestamp(),
    });
    await writeAudit('moderate_ad', 'adCampaign', adId, `${decision} (${nextStatus}) ${note || ''}`);
    setStatusMsg(`Ad campaign ${adId} ${decision}.`);
    void loadAdminData();
  };

  const handleModerateListing = async (listingId: string, status: 'rejected' | 'approved') => {
    await updateDoc(doc(db, 'listings', listingId), {
      moderationStatus: status,
      isPublic: status === 'approved',
      updatedAt: serverTimestamp(),
    });
    await writeAudit('moderate_listing', 'listing', listingId, status);
    setStatusMsg(`Listing ${listingId} marked ${status}.`);
    void loadAdminData();
  };

  const handleAdvanceTransaction = async (
    tx: TransactionRecord,
    nextState: 'Payout Processing' | 'Settled' | 'Refunded'
  ) => {
    const nextHistory = [
      ...(tx.history || []),
      {
        state: nextState,
        actorId: user?.uid || 'admin',
        actorName: 'Admin Ops',
        note: `Admin set state to ${nextState}`,
        timestamp: new Date().toISOString(),
      },
    ].slice(-32);
    await updateDoc(doc(db, 'transactions', tx.id), {
      state: nextState,
      ...(nextState === 'Refunded' ? { paymentStatus: 'refunded' } : {}),
      history: nextHistory,
      updatedAt: serverTimestamp(),
    });
    await writeAudit('tx_state_update', 'transaction', tx.id, nextState);
    setStatusMsg(`Transaction ${tx.id} updated to ${nextState}.`);
    void loadAdminData();
  };

  const handleResolveDispute = async (
    disputeId: string,
    status: 'resolved_release' | 'resolved_refund'
  ) => {
    await updateDoc(doc(db, 'disputes', disputeId), {
      status,
      adminResolutionNote: `Admin marked ${status}`,
      updatedAt: serverTimestamp(),
    });
    await writeAudit('resolve_dispute', 'dispute', disputeId, status);
    setStatusMsg(`Dispute ${disputeId} resolved (${status}).`);
    void loadAdminData();
  };

  const handleDeleteMedia = async (fileId: string) => {
    if (!user) return;
    const token = await user.getIdToken();
    const res = await fetch(`/api/uploads/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      await writeAudit('remove_media', 'mediaAsset', fileId, 'Removed by admin');
      setStatusMsg(`Media file ${fileId} removed from persistent storage.`);
      void loadAdminData();
    }
  };

  const handleCleanupStaging = async () => {
    if (!user) return;
    const token = await user.getIdToken();
    const res = await fetch('/api/uploads/cleanup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { removedCount?: number };
    setStatusMsg(`Cleaned up ${data.removedCount ?? 0} abandoned staging upload(s).`);
    void loadAdminData();
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-light-surface grid place-items-center">
        <Loader2 className="w-6 h-6 animate-spin text-brand-purple" aria-hidden="true" />
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="min-h-screen bg-light-surface text-light-on-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-light-surface-container border border-light-outline p-6 flex flex-col gap-4 text-center">
          <ShieldAlert className="w-10 h-10 text-error mx-auto" aria-hidden="true" />
          <h1 className="font-headline text-2xl font-bold">Admin RBAC Access Required</h1>
          <p className="text-sm text-light-on-surface-variant">
            This console is restricted to verified OUTS11 platform administrators. All access checks
            are enforced both in the UI and in Firestore Security Rules.
          </p>
          {!user ? (
            <button
              type="button"
              onClick={() => signInGoogle().catch(() => {})}
              className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold mx-auto cursor-pointer"
            >
              Sign in with Admin Google Account
            </button>
          ) : (
            <Link
              href="/dashboard"
              className="px-5 py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold mx-auto"
            >
              Back to Student Dashboard
            </Link>
          )}
        </div>
      </div>
    );
  }

  const totalPlatformCommissionPaise = transactions.reduce(
    (sum, t) => sum + Number(t.platformRevenuePaise || 0),
    0
  );

  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface flex flex-col">
      <header className="sticky top-0 z-30 bg-brand-midnight text-on-brand-midnight px-4 sm:px-6 py-2.5 min-h-16 flex flex-wrap items-center justify-between gap-3 border-b border-dark-outline">
        <div className="flex items-center gap-3">
          <BrandLogo href="/dashboard" size="sm" />
          <span className="px-2.5 py-0.5 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold">
            Admin Console
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/contact#support"
            className="px-3.5 py-1.5 rounded-full bg-dark-surface-container border border-dark-outline text-xs font-bold hover:border-brand-orange transition-colors"
          >
            Support Desk
          </Link>
          <button
            type="button"
            onClick={() => void loadAdminData()}
            className="px-3 py-1.5 rounded-full bg-dark-surface-container border border-dark-outline text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <Link
            href="/dashboard"
            className="px-3.5 py-1.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold inline-flex items-center gap-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Dashboard</span>
          </Link>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto p-6 flex flex-col gap-6">
        {statusMsg && (
          <div className="p-3 rounded-2xl bg-success-soft text-on-success-soft text-xs font-bold flex items-center justify-between">
            <span>{statusMsg}</span>
            <button type="button" onClick={() => setStatusMsg('')} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'users', label: `Users & Student ID (${users.length})` },
              { id: 'ads', label: `Ads Moderation (${ads.length})` },
              { id: 'listings', label: `Listings (${listings.length})` },
              { id: 'transactions', label: `Transactions (${transactions.length})` },
              { id: 'disputes', label: `Disputes (${disputes.length})` },
              { id: 'reports', label: `Reports & Feedback (${reports.length + feedbacks.length})` },
              { id: 'media', label: `Media & Storage (${mediaFiles.length})` },
              { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-full text-xs font-bold cursor-pointer ${
                tab === t.id
                  ? 'bg-brand-purple text-on-brand-purple'
                  : 'bg-light-surface-container border border-light-outline hover:border-brand-purple'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* OVERVIEW */}
        {tab === 'overview' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
              <Users className="w-5 h-5 text-brand-purple mb-2" aria-hidden="true" />
              <span className="text-xs font-bold text-light-on-surface-variant block">
                Registered Profiles
              </span>
              <span className="font-mono text-2xl font-bold">{users.length}</span>
            </div>
            <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
              <Megaphone className="w-5 h-5 text-brand-orange mb-2" aria-hidden="true" />
              <span className="text-xs font-bold text-light-on-surface-variant block">
                Pending Ad Reviews
              </span>
              <span className="font-mono text-2xl font-bold">
                {ads.filter((a) => a.moderationStatus === 'pending').length}
              </span>
            </div>
            <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
              <Shield className="w-5 h-5 text-brand-purple mb-2" aria-hidden="true" />
              <span className="text-xs font-bold text-light-on-surface-variant block">
                Tracked 5%+5% Commission
              </span>
              <span className="font-mono text-2xl font-bold">
                {formatInrFromPaise(totalPlatformCommissionPaise)}
              </span>
            </div>
            <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
              <HardDrive className="w-5 h-5 text-brand-purple mb-2" aria-hidden="true" />
              <span className="text-xs font-bold text-light-on-surface-variant block">
                Persistent Storage Used
              </span>
              <span className="font-mono text-2xl font-bold">
                {storageUsage ? formatBytes(storageUsage.totalActiveBytes) : '0 B'}
              </span>
            </div>
          </div>
        )}

        {/* USERS & STUDENT ID QUEUE */}
        {tab === 'users' && (
          <div className="flex flex-col gap-3">
            {users.map((u) => (
              <div
                key={u.uid}
                className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="text-sm font-bold">
                    {u.fullName}{' '}
                    <span className="text-light-on-surface-variant font-normal">({u.email || u.uid})</span>
                  </p>
                  <p className="text-light-on-surface-variant">
                    Role: <strong>{u.role}</strong> · Student Status:{' '}
                    <strong className="uppercase text-brand-purple">{u.studentVerificationStatus}</strong>
                    {u.collegeName ? ` · ${u.collegeName} (${u.collegeEmail || ''})` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {u.collegeIdFileId && (
                    <button
                      type="button"
                      onClick={() => void handleOpenPrivateFile(u.collegeIdFileId!)}
                      className="px-3 py-1.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold cursor-pointer"
                    >
                      Inspect Private ID
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleVerifyStudent(u.uid, 'verified')}
                    className="px-3 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer"
                  >
                    Approve ID
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleVerifyStudent(u.uid, 'rejected')}
                    className="px-3 py-1.5 rounded-full border border-light-outline text-error font-bold cursor-pointer"
                  >
                    Reject ID
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleSuspend(u)}
                    className="px-3 py-1.5 rounded-full bg-error-soft text-on-error-soft font-bold cursor-pointer"
                  >
                    {u.isSuspended ? 'Unsuspend' : 'Suspend'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ADS MODERATION */}
        {tab === 'ads' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ads.map((ad) => (
              <div
                key={ad.id}
                className="p-4 rounded-3xl bg-light-surface-container border border-light-outline flex flex-col gap-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{ad.businessName} — {ad.title}</span>
                  <span className="px-2 py-0.5 rounded-full bg-brand-lavender font-bold uppercase">
                    {ad.moderationStatus}
                  </span>
                </div>
                <p>{ad.offerText}</p>
                <p className="text-light-on-surface-variant">
                  Link: {ad.destinationUrl} · {ad.days} days · Total {formatInrFromPaise(ad.totalPaise)}
                </p>
                {ad.mediaAttachments && ad.mediaAttachments.length > 0 && (
                  <AttachmentGallery attachments={ad.mediaAttachments} contextId={ad.id} compact />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleModerateAd(ad.id, 'approved')}
                    className="px-4 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer"
                  >
                    Approve Sponsored Ad
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleModerateAd(ad.id, 'rejected', 'Policy or quality violation')}
                    className="px-4 py-1.5 rounded-full bg-error text-on-error font-bold cursor-pointer"
                  >
                    Reject Ad
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* LISTINGS MODERATION */}
        {tab === 'listings' && (
          <div className="flex flex-col gap-2.5">
            {listings.map((l) => (
              <div
                key={l.id}
                className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-bold text-sm">{l.title}</span>
                  <p className="text-light-on-surface-variant">
                    {l.category} · Owner: {l.ownerName} · Status: {l.status} · Mod: {l.moderationStatus}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleModerateListing(l.id, 'approved')}
                    className="px-3 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleModerateListing(l.id, 'rejected')}
                    className="px-3 py-1.5 rounded-full bg-error text-on-error font-bold cursor-pointer"
                  >
                    Reject / Hide
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TRANSACTIONS & PAYOUTS */}
        {tab === 'transactions' && (
          <div className="flex flex-col gap-3">
            {transactions.map((tx) => (
              <div
                key={tx.id}
                className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-sm">{tx.title}</p>
                  <p className="text-light-on-surface-variant">
                    State: <strong>{tx.state}</strong> · Total {formatInrFromPaise(tx.customerTotalPaise)} ·
                    Platform 10%: {formatInrFromPaise(tx.platformRevenuePaise)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleAdvanceTransaction(tx, 'Payout Processing')}
                    className="px-3 py-1.5 rounded-full bg-brand-purple text-on-brand-purple font-bold cursor-pointer"
                  >
                    Payout Processing
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAdvanceTransaction(tx, 'Settled')}
                    className="px-3 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer"
                  >
                    Settle
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAdvanceTransaction(tx, 'Refunded')}
                    className="px-3 py-1.5 rounded-full bg-brand-orange text-on-brand-orange font-bold cursor-pointer"
                  >
                    Mark Refunded
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* DISPUTES */}
        {tab === 'disputes' && (
          <div className="flex flex-col gap-3">
            {disputes.map((d) => (
              <div
                key={d.id}
                className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-col gap-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">
                    Dispute ({d.category}) · Raised by {d.raisedByName}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-error-soft font-bold uppercase">
                    {d.status}
                  </span>
                </div>
                <p>{d.description}</p>
                {d.evidenceAttachments && d.evidenceAttachments.length > 0 && (
                  <AttachmentGallery attachments={d.evidenceAttachments} contextId={d.id} compact />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleResolveDispute(d.id, 'resolved_release')}
                    className="px-3.5 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer"
                  >
                    Resolve — Release to Provider
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolveDispute(d.id, 'resolved_refund')}
                    className="px-3.5 py-1.5 rounded-full bg-brand-orange text-on-brand-orange font-bold cursor-pointer"
                  >
                    Resolve — Refund Customer
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* REPORTS & FEEDBACK */}
        {tab === 'reports' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="flex flex-col gap-2.5">
              <h3 className="font-bold text-sm">Safety &amp; Copyright Reports</h3>
              {reports.map((r) => (
                <div key={r.id} className="p-3.5 rounded-2xl bg-light-surface-container border border-light-outline">
                  <p className="font-bold">{r.reason} ({r.targetType}) — {r.status}</p>
                  <p className="text-light-on-surface-variant mt-1">{r.details}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2.5">
              <h3 className="font-bold text-sm">User Feedback Submissions</h3>
              {feedbacks.map((f) => (
                <div key={f.id} className="p-3.5 rounded-2xl bg-light-surface-container border border-light-outline flex flex-col gap-2">
                  <p className="font-bold">{f.category} ({f.sourceContext || 'app'})</p>
                  <p className="text-light-on-surface-variant">{f.message}</p>
                  {f.attachments && f.attachments.length > 0 && (
                    <AttachmentGallery attachments={f.attachments} contextId={f.id} compact />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MEDIA & STORAGE */}
        {tab === 'media' && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-sm">Persistent Media &amp; Quarantine Monitor</p>
                <p className="text-light-on-surface-variant">
                  Active: {storageUsage?.totalActiveFiles || 0} files (
                  {formatBytes(storageUsage?.totalActiveBytes || 0)}) · Quarantined:{' '}
                  {storageUsage?.totalQuarantinedFiles || 0} · Staging:{' '}
                  {storageUsage?.totalStagingFiles || 0}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCleanupStaging()}
                className="px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold cursor-pointer"
              >
                Cleanup Abandoned Staging Uploads
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {mediaFiles.map((f) => (
                <div
                  key={f.fileId}
                  className="p-3.5 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold">
                      {f.originalName}{' '}
                      <span className="text-light-on-surface-variant font-normal">
                        ({formatBytes(f.sizeBytes)} · {f.module} · {f.visibility})
                      </span>
                    </p>
                    <p className="text-light-on-surface-variant">
                      Owner: {f.ownerName} · Status: {f.status} · Scan: {f.scanSummary}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {f.moderationStatus === 'quarantined' && (
                      <span className="px-2 py-0.5 rounded-full bg-error-soft text-error font-bold inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                        <span>Quarantined</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleOpenPrivateFile(f.fileId)}
                      className="px-3 py-1 rounded-full bg-brand-lavender font-bold cursor-pointer"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMedia(f.fileId)}
                      className="px-3 py-1 rounded-full bg-error-soft text-error font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AUDIT LOGS */}
        {tab === 'audit' && (
          <div className="flex flex-col gap-2 text-xs">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 rounded-2xl bg-light-surface-container border border-light-outline flex items-center justify-between gap-2"
              >
                <span>
                  <CheckCircle2 className="w-3.5 h-3.5 inline text-brand-purple mr-1" aria-hidden="true" />
                  <strong>{log.action}</strong> on {log.targetType} ({log.targetId}) —{' '}
                  {log.note || ''}
                </span>
                <span className="text-light-on-surface-variant">{log.actorEmail}</span>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
