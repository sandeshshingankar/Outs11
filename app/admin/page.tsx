'use client';
import RentalPreview from '@/components/RentalPreview';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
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
import { usePopup } from '@/components/PopupProvider';
import { emitNotification } from '@/lib/notifications';
import { BrandLogo } from '@/components/BrandLogo';
import { AttachmentGallery } from '@/components/AttachmentGallery';
import { estimateGatewayChargePaise, formatInrFromPaise } from '@/lib/commission';
import { formatBytes, UploadedAttachment } from '@/lib/media-client';
import { TransactionRecord } from '@/lib/marketplace-data';
import {AdsCampaignModal,AdCampaignRecord} from '@/components/AdsCampaignModal';
import {CreateListingModal,CreateActionMode} from '@/components/CreateListingModal';
import {RemovePost,TrashBin} from '@/components/TrashBin';
import SupportDesk from '@/components/SupportDesk';

type HistoricalOrderState =
  | 'CREATED'
  | 'PENDING'
  | 'PAID'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'REFUND_FAILED';

type AdminTab =
  | 'overview'
  | 'payments'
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
  ownerId?: string;
  ownerName: string;
  status: string;
  moderationStatus: string;
  baseAmountPaise: number;
  fundingStatus?: string;
  fundingGateway?: string;
}

interface AdminDisputeRow {
  id: string;
  transactionId: string;
  raisedById?: string;
  againstId?: string;
  raisedByName: string;
  category: string;
  description: string;
  status: string;
  evidenceAttachments: UploadedAttachment[];
}

interface AdminReportRow {
  id: string;
  reporterId?: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string;
  status: string;
  adminNote?: string;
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

interface AdminLedgerOrderRow {
  orderId: string;
  purpose: string;
  recordId: string;
  payerUid: string;
  expectedAmountPaise: number;
  currency: string;
  environment: 'historical_test' | 'historical_live';
  orderState: HistoricalOrderState;
  status: string;
  paymentId: string | null;
  refundId: string | null;
  refundedAmountPaise: number;
  refundReason: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  lastErrorDescription: string | null;
  createdAt: string;
  updatedAt: string;
}

interface AdminWebhookRow {
  eventId: string;
  event: string;
  orderId?: string;
  outcome: string;
  receivedAt: string;
}

interface AdminPaymentsTelemetry {
  gateway: {
    mode: string;
    configured: boolean;
    livePaymentsEnabled: boolean;
    message?: string;
  };
  backendDbAccess: {
    available: boolean;
    method?: string;
    reason?: string;
  };
  durableLedgerAvailable?: boolean;
  durableLedgerBlocker?: string | null;
  countsByState: Record<HistoricalOrderState, number>;
  testSummary: {
    ordersCount: number;
    paidVolumePaise: number;
    refundedPaise: number;
  };
  liveSummary: {
    ordersCount: number;
    paidVolumePaise: number;
    refundedPaise: number;
  };
  totalWebhookEventsCount: number;
  recentWebhookEvents: AdminWebhookRow[];
  orders: AdminLedgerOrderRow[];
}

const ORDER_STATE_BADGE_STYLES: Record<HistoricalOrderState, string> = {
  CREATED: 'bg-light-surface border border-light-outline text-light-on-surface-variant',
  PENDING: 'bg-warning-soft text-on-warning-soft',
  PAID: 'bg-success-soft text-on-success-soft',
  FAILED: 'bg-error-soft text-on-error-soft',
  CANCELLED: 'bg-light-surface border border-light-outline text-light-on-surface-variant',
  REFUND_PENDING: 'bg-amber-100 text-amber-950',
  PARTIALLY_REFUNDED: 'bg-amber-100 text-amber-950',
  REFUNDED: 'bg-brand-lavender text-on-brand-lavender',
  REFUND_FAILED: 'bg-error-soft text-on-error-soft',
};

export default function AdminConsolePage() {
  const { user, authReady, isAdmin, signInGoogle } = useFirebase();
  const { confirm, toast } = usePopup();

  const [tab, setTab] = useState<AdminTab>('overview');

  const [compose,setCompose]=useState<CreateActionMode|'ads'|null>(null);
  const [official,setOfficial]=useState<AdCampaignRecord[]>([]);
  const [inbox,setInbox]=useState(false);
  const [filters,setFilters]=useState<Record<string,string>>({});
  const term=filters[tab]||'';
  const matchesRow=(v:object)=>Object.values(v).some(x=>typeof x==='string'&&x.toLowerCase().includes(term.trim().toLowerCase()));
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
  const [paymentsData, setPaymentsData] = useState<AdminPaymentsTelemetry | null>(null);

  const [pendingOnlyUsers, setPendingOnlyUsers] = useState(false);
  const [paymentEnvFilter, setPaymentEnvFilter] = useState<'all' | 'historical_test' | 'historical_live'>('all');
  const [visibleLimit, setVisibleLimit] = useState(30);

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
        getDocs(query(collection(db, 'users'), limit(120))),
        getDocs(query(collection(db, 'adCampaigns'), limit(80))),
        getDocs(query(collection(db, 'listings'), limit(120))),
        getDocs(query(collection(db, 'transactions'), limit(120))),
        getDocs(query(collection(db, 'disputes'), limit(80))),
        getDocs(query(collection(db, 'reports'), limit(80))),
        getDocs(query(collection(db, 'feedback'), limit(80))),
        getDocs(query(collection(db, 'auditLogs'), limit(100))),
      ]);

      setUsers(
        uSnap.docs.map((d) => ({
          uid: d.id,
          ...(d.data() as Omit<AdminUserRow, 'uid'>),
        }))
      );
      const notices=await getDocs(collection(db,'officialAds')).catch(()=>null);
      setOfficial(notices?.docs.filter(d=>!d.data().trashKey).map(d=>({...d.data(),id:d.id} as AdCampaignRecord))||[]);
      setAds(aSnap.docs.filter(d=>!d.data().trashKey).map((d) => ({ id: d.id, ...(d.data() as Omit<AdCampaignRecord, 'id'>) })));

      setListings(
        lSnap.docs.filter(d => !d.data().trashKey && ['Tasks','Learn','Partner'].includes(d.data().category)).map((d) => {

          const x = d.data();
          return {
            id: d.id,
            title: x.title || 'Listing',
            category: x.category || 'Tasks',
            ownerId: typeof x.ownerId === 'string' ? x.ownerId : undefined,
            ownerName: x.ownerName || 'Student',
            status: x.status || 'open',
            moderationStatus: x.moderationStatus || 'approved',
            baseAmountPaise: Number(x.baseAmountPaise || 0),
            fundingStatus: x.fundingStatus,
            fundingGateway: x.fundingGateway,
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
      const [mediaRes, payRes] = await Promise.all([
        fetch('/api/uploads?scope=admin', {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch('/api/admin/payments', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        }),
      ]);

      if (mediaRes.ok) {
        const mediaJson = (await mediaRes.json()) as {
          usage?: StorageUsageSummary;
          files?: AdminMediaRow[];
        };
        if (mediaJson.usage) setStorageUsage(mediaJson.usage);
        if (mediaJson.files) setMediaFiles(mediaJson.files);
      }

      if (payRes.ok) {
        const payJson = (await payRes.json()) as AdminPaymentsTelemetry;
        setPaymentsData(payJson);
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
    if (user && uid === user.uid) {
      setStatusMsg('Self-verification is blocked. Another admin must review this profile.');
      return;
    }
    await updateDoc(doc(db, 'users', uid), {
      studentVerificationStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAudit('student_verification', 'user', uid, `Marked ${nextStatus}`);
    if (user) {
      void emitNotification({
        recipientId: uid,
        actorId: user.uid,
        actorName: 'OUTS11 Admin',
        type: 'verification',
        title: nextStatus === 'verified' ? 'Student ID Verified ✓' : 'Student ID Review Update',
        body:
          nextStatus === 'verified'
            ? 'Your campus ID was approved by OUTS11 Admin.'
            : 'Your student ID submission was rejected. Open Profile to resubmit.',
        linkTab: 'Profile',
        targetCollection: 'users',
        targetId: uid,
      });
    }
    setStatusMsg(`Student ${uid} verification marked ${nextStatus}.`);
    void loadAdminData();
  };

  const handleToggleSuspend = async (u: AdminUserRow) => {
    if (user && u.uid === user.uid) {
      setStatusMsg('You cannot suspend your own active admin account.');
      return;
    }
    const nextSuspended = !u.isSuspended;
    const ok = await confirm({
      title: nextSuspended ? `Suspend ${u.fullName}?` : `Reactivate ${u.fullName}?`,
      message: nextSuspended
        ? 'Suspending pauses this account from applying or posting.'
        : 'Reactivating restores normal campus access for this student.',
      confirmLabel: nextSuspended ? 'Suspend User' : 'Unsuspend',
      tone: nextSuspended ? 'danger' : 'primary',
    });
    if (!ok) return;

    await updateDoc(doc(db, 'users', u.uid), {
      isSuspended: nextSuspended,
      updatedAt: serverTimestamp(),
    });
    await writeAudit(
      nextSuspended ? 'suspend_user' : 'unsuspend_user',
      'user',
      u.uid
    );
    if (user) {
      void emitNotification({
        recipientId: u.uid,
        actorId: user.uid,
        actorName: 'OUTS11 Admin',
        type: 'system',
        title: nextSuspended ? 'Account paused' : 'Account reactivated',
        body: nextSuspended
          ? 'Your account access was temporarily paused. Contact Support Desk for appeal details.'
          : 'Your OUTS11 account has been reactivated.',
        linkTab: 'Support Desk',
        targetCollection: 'users',
        targetId: u.uid,
      });
    }
    setStatusMsg(`User ${u.fullName} ${nextSuspended ? 'suspended' : 'reactivated'}.`);
    void loadAdminData();
  };

  const handleModerateAd = async (
    adId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => {
    const targetAd = ads.find((a) => a.id === adId);
    if (!targetAd) return;
    const livePaid =
      targetAd.paymentStatus === 'verified' &&
      (targetAd.paymentMode === 'razorpay_live' || targetAd.paymentMode === 'payu_live');
    const nextStatus = decision !== 'approved' ? 'rejected'
      : livePaid ? 'active'
      : (targetAd.paymentStatus ?? 'unpaid') === 'unpaid' ? 'approved_unpaid' : 'paused';

    await updateDoc(doc(db, 'adCampaigns', adId), {
      moderationStatus: decision,
      status: nextStatus,
      ...(note ? { moderationNote: note.slice(0, 300) } : {}),
      updatedAt: serverTimestamp(),
    });
    await writeAudit('moderate_ad', 'adCampaign', adId, `${decision} (${nextStatus}) ${note || ''}`);
    if (user && targetAd.ownerId) {
      void emitNotification({
        recipientId: targetAd.ownerId,
        actorId: user.uid,
        actorName: 'OUTS11 Admin',
        type: 'ad',
        title: decision === 'approved' ? 'Ad approved!' : 'Ad campaign rejected',
        body:
          nextStatus === 'approved_unpaid'
            ? `"${targetAd.title.slice(0, 70)}" is approved! Pay from My Posts to activate.`
            : decision === 'approved'
              ? `"${targetAd.title.slice(0, 70)}" was approved.`
              : `"${targetAd.title.slice(0, 70)}" was rejected: ${note || 'Policy violation'}.`,
        linkTab: 'My Posts',
        targetCollection: 'adCampaigns',
        targetId: adId,
      });
    }
    setStatusMsg(nextStatus === 'approved_unpaid' ? 'Approved. The advertiser must pay from their dashboard. This ad is not live.' : `Ad campaign ${adId} ${decision}.`);
    void loadAdminData();
  };

  const handleModerateListing = async (listing: AdminListingRow, status: 'rejected' | 'approved') => {
    const isIsolatedTest =
      listing.fundingGateway === 'razorpay_test' ||
      listing.fundingGateway === 'payu_test' ||
      listing.fundingStatus === 'sandbox_paid' ||
      listing.fundingStatus === 'sandbox_refunded';
    const nonPublicStatus =
      listing.status === 'draft' ||
      listing.status === 'awaiting_payment' ||
      listing.status === 'cancelled' ||
      listing.status === 'in_progress' ||
      listing.status === 'completed' ||
      listing.status === 'closed';
    const nextPublic = status === 'approved' && !isIsolatedTest && !nonPublicStatus;

    await updateDoc(doc(db, 'listings', listing.id), {
      moderationStatus: status,
      isPublic: nextPublic,
      updatedAt: serverTimestamp(),
    });
    await writeAudit(
      'moderate_listing',
      'listing',
      listing.id,
      `${status} (isPublic=${nextPublic})`
    );
    if (user && listing.ownerId) {
      void emitNotification({
        recipientId: listing.ownerId,
        actorId: user.uid,
        actorName: 'OUTS11 Admin',
        type: 'system',
        title: `Post ${status}`,
        body: `"${listing.title.slice(0, 80)}" was marked ${status}.`,
        linkTab: 'My Posts',
        targetCollection: 'listings',
        targetId: listing.id,
      });
    }
    setStatusMsg(
      `Listing ${listing.id} marked ${status}${isIsolatedTest ? ' (kept isolated as Test Mode)' : ''}.`
    );
    void loadAdminData();
  };

  const handleAdvanceTransaction = async () => {
    setStatusMsg('Automated bank payouts are not enabled yet. PayU checkout and refunds remain managed through verified gateway actions.');
  };

  const handleResolveDispute = async (
    disputeId: string,
    status: 'resolved_release' | 'resolved_refund'
  ) => {
    const ok = await confirm({
      title: 'Resolve dispute?',
      message: `Mark dispute ${disputeId} as "${status === 'resolved_release' ? 'Release to Provider' : 'Refund Customer'}"?`,
      confirmLabel: 'Confirm Resolution',
      tone: 'danger',
    });
    if (!ok) return;

    const target = disputes.find((d) => d.id === disputeId);
    await updateDoc(doc(db, 'disputes', disputeId), {
      status,
      adminResolutionNote: `Admin marked ${status}`,
      updatedAt: serverTimestamp(),
    });
    await writeAudit('resolve_dispute', 'dispute', disputeId, status);
    if (user && target) {
      for (const uid of [target.raisedById, target.againstId]) {
        if (!uid) continue;
        void emitNotification({
          recipientId: uid,
          actorId: user.uid,
          actorName: 'OUTS11 Admin',
          type: 'order',
          title: 'Dispute resolved',
          body: `Admin resolved dispute (${status.replace('_', ' ')}).`,
          linkTab: 'Orders',
          targetCollection: 'transactions',
          targetId: target.transactionId,
        });
      }
    }
    setStatusMsg(`Dispute ${disputeId} resolved (${status}).`);
    void loadAdminData();
  };

  const handleModerateReport = async (
    reportId: string,
    status: 'reviewed' | 'action_taken' | 'dismissed',
    note: string
  ) => {
    const target = reports.find((r) => r.id === reportId);
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      adminNote: note.slice(0, 400),
      updatedAt: serverTimestamp(),
    });
    await writeAudit('moderate_report', 'report', reportId, `${status}: ${note}`);
    if (user && target?.reporterId) {
      void emitNotification({
        recipientId: target.reporterId,
        actorId: user.uid,
        actorName: 'OUTS11 Admin',
        type: 'system',
        title: `Report ${status.replace('_', ' ')}`,
        body: note.slice(0, 180),
        linkTab: 'Support Desk',
      });
    }
    setStatusMsg(`Report ${reportId} updated to ${status}.`);
    void loadAdminData();
  };

  const handleDeleteMedia = async (fileId: string) => {
    if (!user) return;
    const ok = await confirm({
      title: 'Delete media permanently?',
      message: `Remove file "${fileId}" from persistent media storage?`,
      confirmLabel: 'Remove File',
      tone: 'danger',
    });
    if (!ok) return;

    const token = await user.getIdToken();
    const res = await fetch(`/api/uploads/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      await writeAudit('remove_media', 'mediaAsset', fileId, 'Removed by admin');
      setStatusMsg(`Media file ${fileId} removed from persistent storage.`);
      toast('Media file removed.', 'success');
      void loadAdminData();
    } else {
      const errData = (await res.json().catch(() => ({}))) as { message?: string };
      toast(errData.message || 'Could not remove media file.', 'error');
    }
  };

  const handleCleanupStaging = async () => {
    if (!user) return;
    const ok = await confirm({
      title: 'Cleanup abandoned staging uploads?',
      message: 'Remove unattached temporary staging files from storage?',
      confirmLabel: 'Run Cleanup',
      tone: 'danger',
    });
    if (!ok) return;

    const token = await user.getIdToken();
    const res = await fetch('/api/uploads/cleanup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json().catch(() => ({}))) as { removedCount?: number; message?: string };
    if (!res.ok) {
      toast(data.message || 'Could not clean up staging files.', 'error');
      return;
    }
    setStatusMsg(`Cleaned up ${data.removedCount ?? 0} abandoned staging upload(s).`);
    toast(`Removed ${data.removedCount ?? 0} staging file(s).`, 'success');
    void loadAdminData();
  };

  // Financial & Risk Metrics (strictly separating Test vs Real)
  const metrics = useMemo(() => {
    const isTestTx = (t: TransactionRecord) =>
      t.paymentGateway === 'razorpay_test' ||
      t.paymentGateway === 'payu_test' ||
      t.paymentGateway === 'upi_gateway_sandbox' ||
      t.paymentGateway === 'dev_mock' ||
      t.paymentStatus === 'sandbox_paid' ||
      t.paymentStatus === 'sandbox_refunded' ||
      t.paymentStatus === 'dev_mock_paid' ||
      t.paymentStatus === 'dev_mock_refunded';

    const realActiveTxs = transactions.filter(
      (t) =>
        !isTestTx(t) &&
        t.paymentStatus === 'verified' &&
        t.state !== 'Cancelled' &&
        t.state !== 'Refunded'
    );
    const realVolumePaise = realActiveTxs.reduce(
      (s, t) => s + Number(t.customerTotalPaise || 0),
      0
    );
    const realGrossCommissionPaise = realActiveTxs.reduce(
      (s, t) => s + Number(t.platformRevenuePaise || 0),
      0
    );
    const realRefundedTxs = transactions.filter(
      (t) => !isTestTx(t) && (t.state === 'Refunded' || t.paymentStatus === 'refunded')
    );
    const realRefundCommissionAdjustmentPaise = realRefundedTxs.reduce(
      (s, t) => s + Number(t.platformRevenuePaise || 0),
      0
    );
    const realEstGatewayPaise = estimateGatewayChargePaise(realVolumePaise);
    const realEstNetPaise =
      realGrossCommissionPaise - realEstGatewayPaise - realRefundCommissionAdjustmentPaise;

    const testTxs = transactions.filter((t) => isTestTx(t));
    const testCommissionPaise = testTxs
      .filter((t) => t.state !== 'Cancelled' && t.state !== 'Refunded')
      .reduce((s, t) => s + Number(t.platformRevenuePaise || 0), 0);

    // Repeat cancellation counts per user (advisory flag only)
    const cancelCountsByUid: Record<string, number> = {};
    for (const t of transactions) {
      if (t.state === 'Cancelled' || t.state === 'Refunded') {
        cancelCountsByUid[t.customerId] = (cancelCountsByUid[t.customerId] || 0) + 1;
      }
    }

    // Daily & Monthly breakdown from historical payment records
    const dailyMap = new Map<string, { testCount: number; liveCount: number; testVol: number; liveVol: number }>();
    const monthlyMap = new Map<string, { testCount: number; liveCount: number; testVol: number; liveVol: number }>();
    for (const o of paymentsData?.orders || []) {
      const day = (o.createdAt || '').slice(0, 10) || 'Unknown';
      const month = (o.createdAt || '').slice(0, 7) || 'Unknown';
      const isTest = o.environment === 'historical_test';
      const isPaid = o.orderState === 'PAID' || o.orderState === 'PARTIALLY_REFUNDED' || o.orderState === 'REFUNDED';

      const dEntry = dailyMap.get(day) || { testCount: 0, liveCount: 0, testVol: 0, liveVol: 0 };
      if (isTest) {
        dEntry.testCount += 1;
        if (isPaid) dEntry.testVol += o.expectedAmountPaise;
      } else {
        dEntry.liveCount += 1;
        if (isPaid) dEntry.liveVol += o.expectedAmountPaise;
      }
      dailyMap.set(day, dEntry);

      const mEntry = monthlyMap.get(month) || { testCount: 0, liveCount: 0, testVol: 0, liveVol: 0 };
      if (isTest) {
        mEntry.testCount += 1;
        if (isPaid) mEntry.testVol += o.expectedAmountPaise;
      } else {
        mEntry.liveCount += 1;
        if (isPaid) mEntry.liveVol += o.expectedAmountPaise;
      }
      monthlyMap.set(month, mEntry);
    }

    return {
      verifiedStudents: users.filter((u) => u.studentVerificationStatus === 'verified').length,
      pendingStudents: users.filter((u) => u.studentVerificationStatus === 'pending').length,
      suspendedUsers: users.filter((u) => u.isSuspended).length,
      openListings: listings.filter((l) => l.status === 'open').length,
      activeOrders: transactions.filter((t) =>
        ['In Progress', 'Work Submitted', 'Under Review', 'Revision Requested'].includes(t.state)
      ).length,
      completedOrders: transactions.filter((t) =>
        ['Completed', 'Payout Processing', 'Settled'].includes(t.state)
      ).length,
      cancelledOrRefundedOrders: transactions.filter((t) =>
        ['Cancelled', 'Refund Processing', 'Refunded'].includes(t.state)
      ).length,
      openDisputes: disputes.filter((d) => d.status === 'open').length,
      openReports: reports.filter((r) => r.status === 'open').length,
      realVolumePaise,
      realGrossCommissionPaise,
      realEstGatewayPaise,
      realRefundCommissionAdjustmentPaise,
      realEstNetPaise,
      testCommissionPaise,
      cancelCountsByUid,
      dailyBreakdown: Array.from(dailyMap.entries()).slice(0, 7),
      monthlyBreakdown: Array.from(monthlyMap.entries()).slice(0, 6),
    };
  }, [transactions, users, listings, disputes, reports, paymentsData]);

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

  const displayedUsers = (
    pendingOnlyUsers
      ? users.filter((u) => u.studentVerificationStatus === 'pending')
      : users
  ).slice(0, visibleLimit);

  const displayedLedgerOrders = (paymentsData?.orders || [])
    .filter((o) => paymentEnvFilter === 'all' || o.environment === paymentEnvFilter)
    .slice(0, visibleLimit);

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

      <main className="outs-admin max-w-7xl w-full mx-auto p-6 flex flex-col gap-6">
        <section className="rounded-2xl bg-white border-2 border-[#191522] text-[#191522] p-4 grid gap-3">
          <h2 className="text-lg font-black">Admin testing</h2>
          <p className="text-sm">UPI tests run on this computer with the local sandbox running. They do not change payment records or publish posts.</p>
          <a className="rounded-xl bg-violet-700 text-white px-4 py-3 font-bold w-fit" href="http://127.0.0.1:18329/gateway-lab" target="_blank" rel="noopener noreferrer">Open local UPI sandbox ↗</a>
          <details><summary className="cursor-pointer font-bold py-2">Rent · Preview only</summary><RentalPreview/></details>
        </section>

<section className="bg-white rounded-3xl shadow-sm p-5 text-[#201535]">
<h2 className="font-bold mb-3">Official posts · Free</h2>
<div className="flex flex-wrap gap-2">
{([['post_task','Task'],['offer_tutoring','Teach'],['find_partner','Partner'],['offer_skills','Skills'],['ads','Header ad']] as const).map(([mode,label])=><button key={mode} className="outs-action outs-primary" onClick={()=>setCompose(mode)}>+ {label}</button>)}
<TrashBin admin refresh={loadAdminData} notify={setStatusMsg}/>
<button className="outs-action" aria-expanded={inbox} onClick={()=>setInbox(!inbox)}>Support inbox</button></div>
{inbox&&<SupportDesk/>}
{compose==='ads'?<AdsCampaignModal official open onClose={()=>setCompose(null)} onSubmitted={()=>{setCompose(null);setTab('ads');void loadAdminData()}}/>:compose&&<CreateListingModal open adminFree initialMode={compose} onClose={()=>setCompose(null)} onPublished={()=>{setCompose(null);setTab('listings');void loadAdminData()}}/>}
</section>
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
              {
                id: 'payments',
                label: `Payments & Refunds (${paymentsData?.orders.length || 0})`,
              },
              { id: 'users', label: `Users & Student ID (${users.length})` },
              { id: 'ads', label: `Ads Moderation (${ads.length})` },
              { id: 'listings', label: `Listings (${listings.length})` },
              { id: 'transactions', label: `Orders (${transactions.length})` },
              { id: 'disputes', label: `Disputes (${disputes.length})` },
              { id: 'reports', label: `Reports & Appeals (${reports.length + feedbacks.length})` },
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
{!['overview','users','payments'].includes(tab)&&<input className="outs-search" type="search" aria-label={'Search '+tab} placeholder={'Search '+tab} value={term} onChange={e=>setFilters({...filters,[tab]:e.target.value})}/>}
        {tab === 'overview' && (

          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
                <Users className="w-5 h-5 text-brand-purple mb-2" aria-hidden="true" />
                <span className="text-xs font-bold text-light-on-surface-variant block">
                  Users (Verified / Pending ID)
                </span>
                <span className="font-mono text-2xl font-bold">{users.length}</span>
                <p className="text-[11px] text-light-on-surface-variant mt-1">
                  {metrics.verifiedStudents} verified ·{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setPendingOnlyUsers(true);
                      setTab('users');
                    }}
                    className="text-brand-purple font-bold underline cursor-pointer"
                  >
                    {metrics.pendingStudents} pending review
                  </button>
                </p>
              </div>

              <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
                <CreditCard className="w-5 h-5 text-brand-purple mb-2" aria-hidden="true" />
                <span className="text-xs font-bold text-light-on-surface-variant block">
                  Orders Breakdown
                </span>
                <span className="font-mono text-2xl font-bold">{transactions.length}</span>
                <p className="text-[11px] text-light-on-surface-variant mt-1">
                  {metrics.activeOrders} active · {metrics.completedOrders} completed ·{' '}
                  {metrics.cancelledOrRefundedOrders} cancelled/refunded
                </p>
              </div>

              <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
                <Megaphone className="w-5 h-5 text-brand-orange mb-2" aria-hidden="true" />
                <span className="text-xs font-bold text-light-on-surface-variant block">
                  Moderation &amp; Disputes
                </span>
                <span className="font-mono text-2xl font-bold">
                  {metrics.openDisputes + metrics.openReports}
                </span>
                <p className="text-[11px] text-light-on-surface-variant mt-1">
                  {metrics.openDisputes} open disputes · {metrics.openReports} open reports ·{' '}
                  {ads.filter((a) => a.moderationStatus === 'pending').length} pending ads
                </p>
              </div>

              <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline">
                <HardDrive className="w-5 h-5 text-brand-purple mb-2" aria-hidden="true" />
                <span className="text-xs font-bold text-light-on-surface-variant block">
                  Storage &amp; Support Desk
                </span>
                <span className="font-mono text-2xl font-bold">
                  {storageUsage ? formatBytes(storageUsage.totalActiveBytes) : '0 B'}
                </span>
                <p className="text-[11px] text-light-on-surface-variant mt-1">
                  <Link href="/contact#support" className="text-brand-purple font-bold underline">
                    Open Support Desk Queue →
                  </Link>
                </p>
              </div>
            </div>

            {/* Financial Summary separating Real vs Test */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-base font-bold flex items-center gap-2">
                    <Shield className="w-4 h-4 text-brand-purple" aria-hidden="true" />
                    <span>Real Revenue Summary (LIVE Only)</span>
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-light-surface border border-light-outline text-[10px] font-bold">
                    {paymentsData?.gateway.livePaymentsEnabled ? 'LIVE ACTIVE' : 'LIVE DISABLED'}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5 text-xs">
                  <div className="flex justify-between">
                    <span>Gross Commission (5% + 5%)</span>
                    <span className="font-mono font-bold">
                      {formatInrFromPaise(metrics.realGrossCommissionPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between text-light-on-surface-variant">
                    <span>− Estimated Gateway Charges (~2.36% MDR+GST)</span>
                    <span className="font-mono">
                      -{formatInrFromPaise(metrics.realEstGatewayPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between text-light-on-surface-variant">
                    <span>− Refund Adjustments</span>
                    <span className="font-mono">
                      -{formatInrFromPaise(metrics.realRefundCommissionAdjustmentPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-light-outline-variant font-bold text-sm text-brand-purple">
                    <span>= Estimated Net Revenue</span>
                    <span className="font-mono">
                      {metrics.realEstNetPaise < 0
                        ? `-${formatInrFromPaise(Math.abs(metrics.realEstNetPaise))}`
                        : formatInrFromPaise(metrics.realEstNetPaise)}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-light-on-surface-variant">
                  Gross platform commission does not equal net profit; real payment gateway
                  charges, taxes, and refunds reduce net revenue. Test Mode transactions are
                  strictly excluded above.
                </p>
              </div>

              <div className="p-5 rounded-3xl bg-amber-50/70 border border-amber-300 flex flex-col gap-3 text-amber-950">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-base font-bold">
                    Test Mode Telemetry (Non-Financial)
                  </h2>
                  <span className="px-2 py-0.5 rounded bg-amber-200 text-[10px] font-extrabold uppercase">
                    TEST ONLY
                  </span>
                </div>
                <div className="flex flex-col gap-1.5 text-xs">
                  <div className="flex justify-between">
                    <span>Historical Test Ledger Orders</span>
                    <span className="font-mono font-bold">
                      {paymentsData?.testSummary.ordersCount ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Simulated Paid Volume</span>
                    <span className="font-mono font-bold">
                      {formatInrFromPaise(paymentsData?.testSummary.paidVolumePaise ?? 0)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Simulated Refunded Volume</span>
                    <span className="font-mono font-bold">
                      {formatInrFromPaise(paymentsData?.testSummary.refundedPaise ?? 0)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-amber-300 font-bold">
                    <span>Simulated Test Commission</span>
                    <span className="font-mono">
                      {formatInrFromPaise(metrics.testCommissionPaise)}
                    </span>
                  </div>
                </div>
                <p className="text-[11px]">
                  Isolated test transactions cannot count as real platform earnings and remain hidden
                  from public campus feeds.
                </p>
              </div>
            </div>

            {/* Daily & Monthly Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline flex flex-col gap-2">
                <h3 className="font-bold text-sm">Daily Gateway Activity (Recent Days)</h3>
                {metrics.dailyBreakdown.length === 0 ? (
                  <p className="text-light-on-surface-variant">No tracked gateway orders yet.</p>
                ) : (
                  metrics.dailyBreakdown.map(([day, d]) => (
                    <div key={day} className="flex items-center justify-between py-1 border-b border-light-outline-variant last:border-b-0">
                      <span className="font-mono font-bold">{day}</span>
                      <span>
                        Test: {d.testCount} ({formatInrFromPaise(d.testVol)}) · Real: {d.liveCount} (
                        {formatInrFromPaise(d.liveVol)})
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="p-5 rounded-3xl bg-light-surface-container border border-light-outline flex flex-col gap-2">
                <h3 className="font-bold text-sm">Monthly Summary</h3>
                {metrics.monthlyBreakdown.length === 0 ? (
                  <p className="text-light-on-surface-variant">No monthly order history yet.</p>
                ) : (
                  metrics.monthlyBreakdown.map(([month, m]) => (
                    <div key={month} className="flex items-center justify-between py-1 border-b border-light-outline-variant last:border-b-0">
                      <span className="font-mono font-bold">{month}</span>
                      <span>
                        Test: {m.testCount} ({formatInrFromPaise(m.testVol)}) · Real: {m.liveCount} (
                        {formatInrFromPaise(m.liveVol)})
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* PAYMENTS & REFUND HISTORY */}
        {tab === 'payments' && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-sm">
                  Server Payment &amp; Refund Ledger ({paymentsData?.gateway.mode || 'loading'})
                </p>
                <p className="text-light-on-surface-variant">
                  Processed webhooks deduplicated: {paymentsData?.totalWebhookEventsCount || 0} ·{' '}
                  Durable Server Ledger:{' '}
                  {paymentsData?.durableLedgerAvailable
                    ? 'Active'
                    : 'Unavailable (Firestore server IAM blocked — fail-closed mode)'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All Environments' },
                    { id: 'historical_test', label: 'Historical Test' },
                    { id: 'historical_live', label: 'Historical Live' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setPaymentEnvFilter(f.id)}
                    className={`px-3 py-1.5 rounded-full font-bold cursor-pointer ${
                      paymentEnvFilter === f.id
                        ? 'bg-brand-purple text-on-brand-purple'
                        : 'bg-light-surface border border-light-outline'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {paymentsData && (
              <div className="flex flex-wrap gap-2">
                {Object.entries(paymentsData.countsByState).map(([state, count]) => (
                  <span
                    key={state}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                      ORDER_STATE_BADGE_STYLES[state as HistoricalOrderState]
                    }`}
                  >
                    {state}: {count}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              {displayedLedgerOrders.length === 0 ? (
                <p className="p-4 rounded-2xl bg-light-surface-container border border-light-outline text-light-on-surface-variant">
                  No payment ledger orders recorded for this filter yet.
                </p>
              ) : (
                displayedLedgerOrders.map((o) => (
                  <div
                    key={o.orderId}
                    className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                            o.environment === 'historical_test'
                              ? 'bg-amber-200 text-amber-950'
                              : 'bg-success-soft text-on-success-soft'
                          }`}
                        >
                          {o.environment === 'historical_test' ? 'HISTORICAL TEST' : 'HISTORICAL LIVE'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            ORDER_STATE_BADGE_STYLES[o.orderState]
                          }`}
                        >
                          {o.orderState}
                        </span>
                        <span className="font-mono font-bold">{o.orderId}</span>
                        <span className="text-light-on-surface-variant">
                          ({o.purpose}: {o.recordId})
                        </span>
                      </div>
                      <p className="text-light-on-surface-variant">
                        Amount: <strong>{formatInrFromPaise(o.expectedAmountPaise)}</strong>
                        {o.refundedAmountPaise > 0 &&
                          ` · Refunded: ${formatInrFromPaise(o.refundedAmountPaise)}`}
                        {o.paymentId && ` · Payment: ${o.paymentId}`}
                        {o.refundId && ` · Refund: ${o.refundId}`}
                      </p>
                      {o.lastErrorDescription && (
                        <p className="text-error font-semibold">{o.lastErrorDescription}</p>
                      )}
                    </div>
                    <div className="text-right text-[11px] text-light-on-surface-variant">
                      <p>Verified by: {o.verifiedBy || 'pending'}</p>
                      <p>{new Date(o.updatedAt || o.createdAt).toLocaleString()}</p>
                    </div>
                  </div>
                ))
              )}
            </div>

            {paymentsData && paymentsData.recentWebhookEvents.length > 0 && (
              <div className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-col gap-2">
                <h3 className="font-bold text-sm">Recent Webhook Events</h3>
                {paymentsData.recentWebhookEvents.slice(0, 15).map((ev) => (
                  <div
                    key={ev.eventId}
                    className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-light-outline-variant last:border-b-0 text-[11px]"
                  >
                    <span>
                      <strong>{ev.event}</strong> ({ev.eventId}) → {ev.outcome}
                    </span>
                    <span className="text-light-on-surface-variant">
                      {new Date(ev.receivedAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* USERS & STUDENT ID QUEUE */}
        {tab === 'users' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPendingOnlyUsers(false)}
                  className={`px-3 py-1.5 rounded-full font-bold cursor-pointer ${
                    !pendingOnlyUsers
                      ? 'bg-brand-purple text-on-brand-purple'
                      : 'bg-light-surface-container border border-light-outline'
                  }`}
                >
                  All Users ({users.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPendingOnlyUsers(true)}
                  className={`px-3 py-1.5 rounded-full font-bold cursor-pointer ${
                    pendingOnlyUsers
                      ? 'bg-brand-orange text-on-brand-orange'
                      : 'bg-light-surface-container border border-light-outline'
                  }`}
                >
                  Pending ID Queue ({metrics.pendingStudents})
                </button>
              </div>
              {users.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((n) => n + 30)}
                  className="font-bold text-brand-purple underline cursor-pointer"
                >
                  Load more rows
                </button>
              )}
            </div>

            {displayedUsers.map((u) => {
              const cancelCount = metrics.cancelCountsByUid[u.uid] || 0;
              return (
                <div
                  key={u.uid}
                  className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="text-sm font-bold">
                      {u.fullName}{' '}
                      <span className="text-light-on-surface-variant font-normal">
                        ({u.email || u.uid})
                      </span>
                    </p>
                    <p className="text-light-on-surface-variant">
                      Role: <strong>{u.role}</strong> · Student Status:{' '}
                      <strong className="uppercase text-brand-purple">
                        {u.studentVerificationStatus}
                      </strong>
                      {u.collegeName ? ` · ${u.collegeName} (${u.collegeEmail || ''})` : ''}
                      {cancelCount >= 2 && (
                        <span className="ml-2 px-2 py-0.5 rounded-full bg-warning-soft text-on-warning-soft font-bold">
                          {cancelCount} cancellations/refunds (review manually)
                        </span>
                      )}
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
                      disabled={u.uid === user.uid}
                      onClick={() => void handleVerifyStudent(u.uid, 'verified')}
                      className="px-3 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer disabled:opacity-40"
                    >
                      Approve ID
                    </button>
                    <button
                      type="button"
                      disabled={u.uid === user.uid}
                      onClick={() => void handleVerifyStudent(u.uid, 'rejected')}
                      className="px-3 py-1.5 rounded-full border border-light-outline text-error font-bold cursor-pointer disabled:opacity-40"
                    >
                      Reject ID
                    </button>
                    <button
                      type="button"
                      disabled={u.uid === user.uid}
                      onClick={() => void handleToggleSuspend(u)}
                      className="px-3 py-1.5 rounded-full bg-error-soft text-on-error-soft font-bold cursor-pointer disabled:opacity-40"
                    >
                      {u.isSuspended ? 'Unsuspend' : 'Suspend'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ADS MODERATION */}
        {tab === 'ads' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
{official.filter(matchesRow).map(ad=><article key={ad.id} className="flex flex-wrap items-center justify-between rounded-2xl p-4 bg-white"><strong>Official · {ad.title}</strong><RemovePost admin kind="officialAds" id={ad.id} refresh={loadAdminData} notify={setStatusMsg}/></article>)}
{ads.filter(matchesRow).map((ad) => (
              <div
                key={ad.id}
                className="p-4 rounded-3xl bg-light-surface-container border border-light-outline flex flex-col gap-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">
                    {ad.businessName} — {ad.title}
                  </span>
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
{ad.moderationStatus!=='rejected'&&<button
                    type="button"
                    onClick={() => void handleModerateAd(ad.id, 'rejected', 'Policy or quality violation')}
                    className="px-4 py-1.5 rounded-full bg-error text-on-error font-bold cursor-pointer"
                  >
                    Reject Ad
                  </button>}
<RemovePost admin kind="adCampaigns" id={ad.id} refresh={loadAdminData} notify={setStatusMsg}/>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* LISTINGS MODERATION */}
        {tab === 'listings' && (
          <div className="flex flex-col gap-2.5">
            {listings.filter(matchesRow).slice(0, visibleLimit).map((l) => (

              <div
                key={l.id}
                className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-bold text-sm">{l.title}</span>
                  <p className="text-light-on-surface-variant">
                    {l.category} · Owner: {l.ownerName} · Status: {l.status} · Mod: {l.moderationStatus}
                    {l.fundingGateway === 'payu_test'
                      ? ' · [PAYU TEST]'
                      : l.fundingStatus === 'sandbox_paid' || l.fundingGateway === 'razorpay_test'
                        ? ' · [LEGACY TEST]'
                        : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleModerateListing(l, 'approved')}
                    className="px-3 py-1.5 rounded-full bg-success text-on-success font-bold cursor-pointer"
                  >
                    Approve
                  </button>
{l.moderationStatus!=='rejected'&&<button
                    type="button"
                    onClick={() => void handleModerateListing(l, 'rejected')}
                    className="px-3 py-1.5 rounded-full bg-error text-on-error font-bold cursor-pointer"
                  >
                    Reject / Hide
                  </button>}
<RemovePost admin kind="listings" id={l.id} refresh={loadAdminData} notify={setStatusMsg}/>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TRANSACTIONS & PAYOUTS */}
        {tab === 'transactions' && (
          <div className="flex flex-col gap-3">
            {transactions.filter(matchesRow).slice(0, visibleLimit).map((tx) => (

              <div
                key={tx.id}
                className="p-4 rounded-2xl bg-light-surface-container border border-light-outline flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-sm">
                    {tx.title}{' '}
                    {(tx.paymentGateway === 'razorpay_test' || tx.paymentGateway === 'payu_test') && (
                      <span className="ml-1 px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-extrabold">
                        {tx.paymentGateway === 'payu_test' ? 'PAYU TEST' : 'LEGACY TEST'}
                      </span>
                    )}
                  </p>
                  <p className="text-light-on-surface-variant">
                    State: <strong>{tx.state}</strong> · Payment: {tx.paymentStatus} · Total{' '}
                    {formatInrFromPaise(tx.customerTotalPaise)} · Gross Commission:{' '}
                    {formatInrFromPaise(tx.platformRevenuePaise)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled
                    onClick={() => void handleAdvanceTransaction()}
                    className="px-3 py-1.5 rounded-full bg-light-surface border border-light-outline text-light-on-surface-variant font-bold cursor-not-allowed opacity-70"
                  >
                    Payouts &amp; Refunds Unavailable
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* DISPUTES */}
        {tab === 'disputes' && (
          <div className="flex flex-col gap-3">
            {disputes.filter(matchesRow).map((d) => (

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

        {/* REPORTS, OFF-PLATFORM ALERTS & APPEALS */}
        {tab === 'reports' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="flex flex-col gap-2.5">
              <h3 className="font-bold text-sm">
                Safety Reports, Off-Platform Flags &amp; Appeals
              </h3>
              {reports.filter(matchesRow).map((r) => {

                const isAppeal = r.details.includes('[USER APPEAL]');
                const isOffPlatform = r.details.includes('[OFF-PLATFORM PAYMENT REQUEST]');
                return (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-2xl bg-light-surface-container border border-light-outline flex flex-col gap-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        {r.reason} ({r.targetType})
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isAppeal && (
                          <span className="px-2 py-0.5 rounded bg-brand-lavender text-on-brand-lavender text-[10px] font-bold">
                            APPEAL
                          </span>
                        )}
                        {isOffPlatform && (
                          <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-bold">
                            OFF-PLATFORM PAYMENT
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-light-surface border border-light-outline uppercase font-bold text-[10px]">
                          {r.status}
                        </span>
                      </div>
                    </div>
                    <p className="text-light-on-surface-variant">{r.details}</p>
                    {r.adminNote && (
                      <p className="text-[11px] font-semibold text-brand-purple">
                        Admin Note: {r.adminNote}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          void handleModerateReport(r.id, 'reviewed', 'Reviewed by OUTS11 Admin')
                        }
                        className="px-2.5 py-1 rounded-full bg-brand-lavender text-on-brand-lavender font-bold cursor-pointer"
                      >
                        Mark Reviewed
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleModerateReport(
                            r.id,
                            'action_taken',
                            isAppeal ? 'Appeal accepted / account updated' : 'Action taken under safety policy'
                          )
                        }
                        className="px-2.5 py-1 rounded-full bg-success text-on-success font-bold cursor-pointer"
                      >
                        {isAppeal ? 'Accept Appeal' : 'Action Taken'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleModerateReport(r.id, 'dismissed', 'No violation confirmed')
                        }
                        className="px-2.5 py-1 rounded-full border border-light-outline font-bold cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-col gap-2.5">
              <h3 className="font-bold text-sm">User Feedback Submissions</h3>
              {feedbacks.filter(matchesRow).map((f) => (

                <div
                  key={f.id}
                  className="p-3.5 rounded-2xl bg-light-surface-container border border-light-outline flex flex-col gap-2"
                >
                  <p className="font-bold">
                    {f.category} ({f.sourceContext || 'app'})
                  </p>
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
              {mediaFiles.filter(matchesRow).map((f) => (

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
            {auditLogs.filter(matchesRow).map((log) => (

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
