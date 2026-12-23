'use client';
import {ActionIcon} from './ActionIcon';
import {Package} from 'lucide-react';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Bookmark,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ExternalLink,
  GraduationCap,
  Home,
  LayoutGrid,
  ListChecks,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { startPayuCheckoutFlow, verifyPayuPayment } from '@/lib/payu-client';
import {
  CreateActionMode,
  CreateDraftPrefill,
  CreateListingModal,
} from '@/components/CreateListingModal';
import { Guide } from './Guide';
import { fetchTrashListingState, RemovePost, TrashBin } from './TrashBin';
import { HeaderAds } from './HeaderAds';
import { TrustModal } from './TrustModal';
import {
  buildLiveNotifications,
  DashboardNotificationItem,
  NotificationBell,
  NotificationsSection,
  useReadNotifications,
} from './NotificationsPanel';
import { AdCampaignRecord, AdsCampaignModal } from '@/components/AdsCampaignModal';
import { ListingDetailModal } from '@/components/ListingDetailModal';
import { TransactionWorkspaceModal } from '@/components/TransactionWorkspaceModal';
import { MessagesModal } from '@/components/MessagesModal';
import { ProfileVerificationModal } from '@/components/ProfileVerificationModal';
import { ContextualFeedbackToast, FeedbackWidget } from '@/components/FeedbackWidget';
import { usePopup } from '@/components/PopupProvider';
import type { AssistantDraftAction } from '@/app/api/ai/agent/route';
import { calculateCommissionQuote, formatInrFromPaise } from '@/lib/commission';
import {
  ApplicationRecord,
  ImageKey,
  ModuleCategory,
  OpportunityItem,
  parseParticipantsFromDeliverables,
  PARTNER_CATEGORIES,
  resolveListingVisual,
  SAMPLE_OPPORTUNITIES,
  TransactionRecord,
} from './partner-data';
import { TransactionState } from '@/lib/transactions';
import { RentModule } from '@/components/RentModule';

type SectionKey =
  | 'dashboard'
  | 'task'
  | 'learn'
  | 'partner'
  | 'rent'
  | 'ads'
  | 'notifications'
  | 'payments'
  | 'settings';

type TaskSubTab =
  | 'find_tasks'
  | 'post_task'
  | 'my_tasks'
  | 'my_applications'
  | 'assigned_tasks'
  | 'drafts'
  | 'completed_tasks';

type LearnSubTab =
  | 'learn_skill'
  | 'teach_skill'
  | 'find_tutors'
  | 'my_learning'
  | 'my_teaching'
  | 'manage_learn';

type PartnerSubTab =
  | 'find_partners'
  | 'find_team'
  | 'post_req'
  | 'my_requests'
  | 'manage_partner';

type AdsSubTab = 'browse_ads' | 'create_ad' | 'my_ads' | 'ad_status' | 'manage_ads';

interface SavedEntry {
  listingId: string;
  title: string;
  category: ModuleCategory;
  priceLabel: string;
}

interface ActivityEntry {
  id: string;
  listingId: string;
  title: string;
  category: ModuleCategory;
  priceLabel: string;
  actionType: string;
  status: 'active' | 'completed' | 'cancelled';
  note: string;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

const MODULE_CARDS: {
  id: 'task' | 'learn' | 'partner' | 'ads' | 'rent';
  title: string;
  tagline: string;
  surfaceClass: string;
  titleClass: string;
  taglineClass: string;
  iconBoxClass: string;
  arrowClass: string;
  decoClass: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'task',
    title: 'Tasks',
    tagline: 'Work. Deliver. Earn.',
    surfaceClass: 'bg-[#D6F64A] hover:bg-[#CFF333]',
    titleClass: 'text-[#191522]',
    taglineClass: 'text-[#2D2A1F]',
    iconBoxClass: 'bg-white text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522]',
    arrowClass: 'text-[#191522] bg-white border-2 border-[#191522]',
    decoClass: 'bg-[#191522]/8',
    icon: ListChecks,
  },
  {
    id: 'learn',
    title: 'Learn',
    tagline: 'Learn it. Teach it.',
    surfaceClass: 'bg-[#75D5FF] hover:bg-[#5FCCFF]',
    titleClass: 'text-[#191522]',
    taglineClass: 'text-[#1A2B36]',
    iconBoxClass: 'bg-white text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522]',
    arrowClass: 'text-[#191522] bg-white border-2 border-[#191522]',
    decoClass: 'bg-[#191522]/8',
    icon: GraduationCap,
  },
  {
    id: 'partner',
    title: 'Partner',
    tagline: 'Find people who share your interests.',
    surfaceClass: 'bg-[#FF91C8] hover:bg-[#FF7DBE]',
    titleClass: 'text-[#191522]',
    taglineClass: 'text-[#3A192A]',
    iconBoxClass: 'bg-white text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522]',
    arrowClass: 'text-[#191522] bg-white border-2 border-[#191522]',
    decoClass: 'bg-[#191522]/8',
    icon: Users,
  },
  {
    id: 'rent',
    title: 'Rent',
    tagline: 'Borrow gear or offer yours.',
    surfaceClass: 'bg-[#EDE2FF] hover:bg-[#E2D2FF]',
    titleClass: 'text-[#191522]',
    taglineClass: 'text-[#4E465F]',
    iconBoxClass: 'bg-white text-[#6025E8] border-2 border-[#191522] shadow-[2px_2px_0_#191522]',
    arrowClass: 'text-[#191522] bg-white border-2 border-[#191522]',
    decoClass: 'bg-[#6025E8]/10',
    icon: Package,
  },
  {
    id: 'ads',
    title: 'Ads',
    tagline: 'Promote your business on campus.',
    surfaceClass: 'bg-[#6025E8] hover:bg-[#521CD4]',
    titleClass: 'text-white',
    taglineClass: 'text-[#EDE2FF]',
    iconBoxClass: 'bg-[#FF8500] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522]',
    arrowClass: 'text-[#191522] bg-[#FF8500] border-2 border-[#191522]',
    decoClass: 'bg-white/10',
    icon: Megaphone,
  },
];

const TASK_TABS: { id: TaskSubTab; label: string }[] = [
  { id: 'find_tasks', label: 'Available' },
  { id: 'my_tasks', label: 'My Tasks' },
  { id: 'my_applications', label: 'My Applications' },
  { id: 'assigned_tasks', label: 'Assigned Tasks' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'completed_tasks', label: 'Completed Tasks' },
];

const LEARN_TABS: { id: LearnSubTab; label: string }[] = [
  { id: 'find_tutors', label: 'Find Student Tutors' },
  { id: 'my_learning', label: 'My Learning' },
  { id: 'my_teaching', label: 'My Teaching' },
  { id: 'manage_learn', label: 'Manage Listings' },
];

const PARTNER_TABS: { id: PartnerSubTab; label: string }[] = [
  { id: 'find_partners', label: 'Explore Partners' },
  { id: 'find_team', label: 'Partner Requests' },
  { id: 'my_requests', label: 'My Requests' },
  { id: 'manage_partner', label: 'Manage Partnerships' },
];

const ADS_TABS: { id: AdsSubTab; label: string }[] = [
  { id: 'browse_ads', label: 'Active Ads' },
  { id: 'my_ads', label: 'My Ads' },
  { id: 'ad_status', label: 'Ad Status' },
  { id: 'manage_ads', label: 'Manage Ads' },
];

const TERMINAL_TX_STATES = new Set<TransactionState>([
  'Completed',
  'Settled',
  'Cancelled',
  'Refunded',
]);

export function DashboardView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const prefersReducedMotion = useReducedMotion();
  const { user, authReady, profile, firstName, goals, isAdmin, isStudentVerified, signInGoogle, logOut } =
    useFirebase();

  const initialModuleParam = searchParams.get('module');
  const initialListingParam = searchParams.get('listing');
  const initialActionParam = searchParams.get('action');
  const initialAdsParam = searchParams.get('ads') === '1';
  const handledDeepLinkRef = useRef(false);

  const activeSection: SectionKey = initialAdsParam ? 'ads' :
    initialModuleParam === 'Tasks' ? 'task' :
    initialModuleParam === 'Learn' ? 'learn' :
    initialModuleParam === 'Partner' ? 'partner' :
    initialModuleParam === 'Rent' ? 'rent' :
    initialModuleParam === 'Ads' ? 'ads' :
    user && initialModuleParam === 'Payments' ? 'payments' :
    user && initialModuleParam === 'Notifications' ? 'notifications' :
    user && initialModuleParam === 'Settings' ? 'settings' : 'dashboard';

  useEffect(() => {
    if (!user?.emailVerified) return;
    const sweep = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const token = await user.getIdToken();
        await fetch('/api/chat/retention', {method:'POST', headers:{Authorization:'Bearer '+token},cache:'no-store'});
      } catch { /* Retry on the next visit or interval. */ }
    };
    const first = window.setTimeout(sweep, 5000);
    const timer = window.setInterval(sweep, 30 * 60 * 1000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [user]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);


  const [taskTab, setTaskTab] = useState<TaskSubTab>('find_tasks');
  const [learnTab, setLearnTab] = useState<LearnSubTab>('find_tutors');
  const [partnerTab, setPartnerTab] = useState<PartnerSubTab>('find_partners');
  const [adsTab, setAdsTab] = useState<AdsSubTab>(initialAdsParam ? 'create_ad' : 'browse_ads');
  const [partnerCategoryFilter, setPartnerCategoryFilter] = useState<string>('All');

  const [nearCampusActive, setNearCampusActive] = useState(false);
  const [locationHint, setLocationHint] = useState('');
  const [savedOnlyFilter, setSavedOnlyFilter] = useState(false);
  const [searches, setSearches] = useState<Record<string, string>>({});

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        setSidebarCollapsed(localStorage.getItem('outs11_sidebar_collapsed') === '1');
      } catch {
        // Storage is optional in private browsing.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const changeSidebar = (collapsed: boolean) => {
    setSidebarCollapsed(collapsed);
    try {
      localStorage.setItem('outs11_sidebar_collapsed', collapsed ? '1' : '0');
    } catch {
      // Keep the visible toggle functional without persistence.
    }
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const searchQuery = searches[activeSection] || '';
  const setSearchQuery = (val: string) =>
    setSearches((prev) => ({ ...prev, [activeSection]: val }));

  const [draftText, setDraftText] = useState('');
  const [display, setDisplay] = useState({ compact: false, motion: false, hideExamples: false });
  const prefKey = 'outs11.display.' + (user?.uid || 'guest');
  useEffect(() => {
    let saved: Partial<typeof display> = {};
    try { saved = JSON.parse(localStorage.getItem(prefKey) || '{}'); } catch {}
    const frame = requestAnimationFrame(() => setDisplay({ compact: saved?.compact === true, motion: saved?.motion === true, hideExamples: saved?.hideExamples === true }));
    return () => cancelAnimationFrame(frame);
  }, [prefKey]);
  const [guideDraft, setGuideDraft] = useState<CreateDraftPrefill | null>(null);
  const [officialAds, setOfficialAds] = useState<AdCampaignRecord[]>([]);
  const [hiddenTrashIds, setHiddenTrashIds] = useState<Set<string>>(() => new Set());

  // Marketplace & user data
  const [publicListings, setPublicListings] = useState<OpportunityItem[]>([]);
  const [myListings, setMyListings] = useState<OpportunityItem[]>([]);
  const [savedItems, setSavedItems] = useState<SavedEntry[]>([]);
  const [myApplications, setMyApplications] = useState<ApplicationRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [approvedAds, setApprovedAds] = useState<AdCampaignRecord[]>([]);
  const [ownerAds, setMyAds] = useState<AdCampaignRecord[]>([]);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<CreateActionMode>('post_task');
  const [editingItem, setEditingItem] = useState<OpportunityItem | null>(null);
  const [adsOpen, setAdsOpen] = useState(initialAdsParam);
  const [detailItem, setDetailItem] = useState<OpportunityItem | null>(null);
  const [activeTx, setActiveTx] = useState<TransactionRecord | null>(null);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [trustModalOpen, setTrustModalOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackContext, setFeedbackContext] = useState('dashboard');
  const [quickFeedbackVisible, setQuickFeedbackVisible] = useState(false);
  const [quickFeedbackLabel, setQuickFeedbackLabel] = useState('Done! How did that go?');
  const [quickFeedbackDismissed, setQuickFeedbackDismissed] = useState(false);
  const [payingAdId, setPayingAdId] = useState<string | null>(null);

  const { confirm, notify } = usePopup();

  const showToast = useCallback(
    (msg: string) => {
      notify(msg);
    },
    [notify]
  );

  const triggerQuickFeedback = useCallback(
    (label: string, ctx: string) => {
      if (quickFeedbackDismissed) return;
      setQuickFeedbackLabel(label);
      setFeedbackContext(ctx);
      setQuickFeedbackVisible(true);
    },
    [quickFeedbackDismissed]
  );

  const [gatewayMode, setGatewayMode] = useState<{
    configured: boolean;
    payuConfigured: boolean;
    payuMode: string;
    upiGatewayConfigured: boolean;
    devMockEnabled: boolean;
    mode: string;
    message?: string;
    setupInstructions?: string[];
  }>({
    configured: false,
    payuConfigured: false,
    payuMode: 'disabled',
    upiGatewayConfigured: false,
    devMockEnabled: false,
    mode: 'disabled',
  });

  useEffect(() => {
    let active = true;
    fetch('/api/payments/config', { cache: 'no-store' })
      .then((r) => r.json())
      .then(
        (data: {
          configured?: boolean;
          payuConfigured?: boolean;
          payuMode?: string;
          upiGatewayConfigured?: boolean;
          devMockEnabled?: boolean;
          mode?: string;
          message?: string;
          setupInstructions?: string[];
        }) => {
          if (active) {
            setGatewayMode({
              configured: Boolean(data.configured),
              payuConfigured: Boolean(data.payuConfigured),
              payuMode: data.payuMode || 'disabled',
              upiGatewayConfigured: Boolean(data.upiGatewayConfigured),
              devMockEnabled: Boolean(data.devMockEnabled),
              mode: data.mode || 'disabled',
              message: data.message,
              setupInstructions: data.setupInstructions,
            });
          }
        }
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    return onSnapshot(
      query(collection(db, 'officialAds'), where('status', '==', 'active')),
      (snap) =>
        setOfficialAds(
          snap.docs.map((d) => ({ ...d.data(), id: d.id, official: true } as AdCampaignRecord))
        ),
      () => setOfficialAds([])
    );
  }, [authReady]);

  const mapListingDoc = useCallback((id: string, data: Record<string, unknown>): OpportunityItem => {
    const cat = data.category as ModuleCategory;
    const status = (data.status as OpportunityItem['status']) || 'open';
    return {
      id,
      ownerId: String(data.ownerId || ''),
      ownerName: String(data.ownerName || 'Student'),
      cat,
      listingMode: (data.listingMode as 'offer' | 'request') || 'request',
      badgeLabel:
        status === 'cancelled'
          ? `Cancelled • ${cat}`
          : status === 'draft'
            ? `Draft • ${cat}`
            : status === 'awaiting_payment'
              ? `Unpaid • ${cat}`
              : `Campus • ${cat}`,
      subTag: String(data.subTag || cat),
      title: String(data.title || 'Campus Listing'),
      description: String(data.description || ''),
      deliverables: data.deliverables ? String(data.deliverables) : undefined,
      deadline: data.deadline ? String(data.deadline) : undefined,
      deliveryMethod: (data.deliveryMethod as 'Online' | 'On-Campus' | 'Hybrid') || 'Hybrid',
      baseAmountPaise: Number(data.baseAmountPaise || 0),
      customerFeePaise: Number(data.customerFeePaise || 0),
      providerFeePaise: Number(data.providerFeePaise || 0),
      customerTotalPaise: Number(data.customerTotalPaise || 0),
      providerPayoutPaise: Number(data.providerPayoutPaise || 0),
      platformRevenuePaise: Number(data.platformRevenuePaise || 0),
      price: String(data.priceLabel || '₹0'),
      fee: String(data.feeLabel || '₹0 fee'),
      net: String(data.netLabel || data.priceLabel || '₹0'),
      avail: String(data.availability || 'Flexible'),
      subtitle: `${String(data.availability || 'Flexible')} · ${
        Number(data.baseAmountPaise || 0) === 0
          ? 'Free'
          : `You earn ${String(data.netLabel || data.priceLabel || '₹0')}`
      }`,
      cta: String(data.ctaLabel || 'View'),
      imageKey: (data.imageKey as ImageKey) || 'coding',
      attachments: Array.isArray(data.attachments) ? data.attachments : [],
      coverFileId: data.coverFileId ? String(data.coverFileId) : undefined,
      campusArea: data.campusArea ? String(data.campusArea) : undefined,
      fundingStatus: data.fundingStatus as OpportunityItem['fundingStatus'],
      fundingGateway: data.fundingGateway as OpportunityItem['fundingGateway'],
      fundingOrderId: data.fundingOrderId ? String(data.fundingOrderId) : undefined,
      fundingPaymentId: data.fundingPaymentId ? String(data.fundingPaymentId) : undefined,
      isPublic: Boolean(data.isPublic),
      isPaused: Boolean(data.isPaused),
      status,
      isSample: false,
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    const adsQ = query(
      collection(db, 'adCampaigns'),
      where('moderationStatus', '==', 'approved'),
      where('status', '==', 'active'),
      where('paymentStatus', '==', 'verified'),
      where('paymentMode', 'in', ['razorpay_live', 'payu_live'])
    );
    return onSnapshot(
      adsQ,
      (snap) => {
        setApprovedAds(snap.docs.map((d) => ({ ...d.data(), id: d.id } as AdCampaignRecord)));
      },
      () => {
        setApprovedAds([]);
        setLoadError('Sponsored ads could not load. Refresh to retry.');
      }
    );
  }, [authReady]);

  const refreshMarketplaceData = useCallback(async () => {
    if (!authReady) return;
    setLoadError('');
    setLoadingFeed(true);

    try {
      const q = query(
        collection(db, 'listings'),
        where('isPublic', '==', true),
        where('moderationStatus', '==', 'approved'),
        where('category', 'in', ['Tasks', 'Learn', 'Partner']),
        where('fundingGateway', 'in', ['none', 'razorpay_live', 'payu_live']),
        where('fundingStatus', 'in', ['not_required', 'unpaid', 'verified']),
        limit(40)
      );
      const snap = await getDocs(q);
      setPublicListings(
        snap.docs
          .map((d) => mapListingDoc(d.id, d.data()))
          .filter(
            (item) =>
              ['Tasks', 'Learn', 'Partner'].includes(item.cat) &&
              item.fundingGateway !== 'razorpay_test' &&
              item.fundingGateway !== 'payu_test' &&
              item.fundingStatus !== 'sandbox_paid'
          )
      );
    } catch {
      setLoadError('Live posts could not load. Check your connection and retry. Examples are for preview only.');
    } finally {
      setLoadingFeed(false);
    }

    if (!user) return;
    const uid = sanitizeId(user.uid);
    let hadError = false;

    let hiddenSet = new Set<string>();
    if (user.emailVerified) {
      const trashState = await fetchTrashListingState().catch(() => ({
        items: [],
        hiddenIds: [],
      }));
      hiddenSet = new Set(trashState.hiddenIds || []);
      setHiddenTrashIds(hiddenSet);
    } else {
      setHiddenTrashIds(new Set());
    }

    try {
      const myQ = query(collection(db, 'listings'), where('ownerId', '==', uid));
      const mySnap = await getDocs(myQ);
      setMyListings(
        mySnap.docs
          .filter(
            (d) =>
              !d.data().trashKey &&
              !hiddenSet.has(`listings:${d.id}`) &&
              ['Tasks', 'Learn', 'Partner'].includes(d.data().category)
          )
          .map((d) => mapListingDoc(d.id, d.data()))
      );
    } catch {
      hadError = true;
    }

    try {
      const savedQ = query(
        collection(db, 'users', uid, 'saved'),
        where('userId', '==', uid),
        limit(50)
      );
      const savedSnap = await getDocs(savedQ);
      setSavedItems(
        savedSnap.docs.map((d) => {
          const data = d.data();
          return {
            listingId: d.id,
            title: data.title,
            category: data.category,
            priceLabel: data.priceLabel,
          };
        })
      );
    } catch {
      hadError = true;
    }

    try {
      const appQ = query(
        collection(db, 'applications'),
        where('applicantId', '==', uid),
        limit(30)
      );
      const appSnap = await getDocs(appQ);
      setMyApplications(
        appSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ApplicationRecord, 'id'>),
        }))
      );
    } catch {
      hadError = true;
    }

    try {
      const actQ = query(collection(db, 'activities'), where('userId', '==', uid), limit(30));
      const actSnap = await getDocs(actQ);
      setActivities(
        actSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            listingId: String(data.listingId || ''),
            title: String(data.title || 'Activity'),
            category: data.category as ModuleCategory,
            priceLabel: String(data.priceLabel || '₹0'),
            actionType: String(data.actionType || ''),
            status: (data.status as ActivityEntry['status']) || 'active',
            note: String(data.note || ''),
          };
        })
      );
    } catch {
      hadError = true;
    }

    if (hadError) {
      setLoadError('Some workspace data could not load. Please retry.');
    }
  }, [authReady, user, mapListingDoc]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refreshMarketplaceData();
    }, 0);
    return () => clearTimeout(t);
  }, [refreshMarketplaceData]);

  useEffect(() => {
    if (!user?.emailVerified) return;
    const uid = sanitizeId(user.uid);
    const stopAds = onSnapshot(
      query(collection(db, 'adCampaigns'), where('ownerId', '==', uid)),
      (snap) => {
        setMyAds(
          snap.docs
            .filter((d) => !d.data().trashKey)
            .map((d) => ({ ...d.data(), id: d.id } as AdCampaignRecord))
        );
      },
      () => setLoadError('Could not load campaign payments. Please reload this page.')
    );
    const stopOrders = onSnapshot(
      query(collection(db, 'transactions'), where('participantIds', 'array-contains', uid)),
      (snap) => {
        setTransactions(
          snap.docs
            .filter((d) => ['Tasks', 'Learn', 'Partner'].includes(d.data().category))
            .map((d) => ({ ...d.data(), id: d.id } as TransactionRecord))
        );
      },
      () => setLoadError('Could not load order payments. Please reload this page.')
    );
    return () => {
      stopAds();
      stopOrders();
    };
  }, [user, user?.emailVerified]);

  useEffect(() => {
    if (user) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const s = localStorage.getItem('outs11_saved');
        if (s) setSavedItems(JSON.parse(s));
      } catch {
        // ignore
      }
    });
    return () => {
      active = false;
    };
  }, [user]);

  const handleToggleNearbyCampus = () => {
    if (nearCampusActive) {
      setNearCampusActive(false);
      setLocationHint('');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        () => {
          setNearCampusActive(true);
          setLocationHint('Near campus');
          showToast('Showing campus & local opportunities');
        },
        () => {
          setNearCampusActive(true);
          setLocationHint('Campus area');
          showToast('Showing campus opportunities');
        },
        { timeout: 5000 }
      );
    } else {
      setNearCampusActive(true);
      setLocationHint('Campus area');
    }
  };

  const allOpportunities = useMemo(
    () => [...publicListings, ...SAMPLE_OPPORTUNITIES],
    [publicListings]
  );

  const savedIds = useMemo(() => new Set(savedItems.map((s) => s.listingId)), [savedItems]);

  const filterFeedByModule = useCallback(
    (cat: ModuleCategory, modeFilter?: 'offer' | 'request') => {
      const q = searchQuery.trim().toLowerCase();
      return allOpportunities.filter((item) => {
        if (item.cat !== cat) return false;
        if (item.status === 'cancelled' || item.status === 'closed') return false;
        if (modeFilter && (item.listingMode || 'request') !== modeFilter) return false;
        if (savedOnlyFilter && !savedIds.has(sanitizeId(item.id))) return false;
        if (
          cat === 'Partner' &&
          partnerCategoryFilter !== 'All' &&
          item.subTag.toLowerCase() !== partnerCategoryFilter.toLowerCase()
        ) {
          return false;
        }
        const matchCampus =
          !nearCampusActive ||
          item.deliveryMethod === 'On-Campus' ||
          item.deliveryMethod === 'Hybrid' ||
          Boolean(item.campusArea);
        const matchQ =
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.subTag.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          (item.campusArea || '').toLowerCase().includes(q);
        return matchCampus && matchQ;
      });
    },
    [allOpportunities, searchQuery, nearCampusActive, savedOnlyFilter, savedIds, partnerCategoryFilter]
  );

  const handleToggleSave = async (item: OpportunityItem, e: React.MouseEvent) => {
    e.stopPropagation();
    const safeListingId = sanitizeId(item.id);
    const alreadySaved = savedIds.has(safeListingId);

    if (user && user.emailVerified) {
      const uid = sanitizeId(user.uid);
      const docRef = doc(db, 'users', uid, 'saved', safeListingId);
      try {
        if (alreadySaved) {
          await deleteDoc(docRef);
          setSavedItems((prev) => prev.filter((s) => s.listingId !== safeListingId));
          showToast('Removed from Saved');
        } else {
          await setDoc(docRef, {
            userId: uid,
            listingId: safeListingId,
            title: item.title.slice(0, 120),
            category: item.cat,
            priceLabel: item.price.slice(0, 30),
            createdAt: serverTimestamp(),
          });
          setSavedItems((prev) => [
            {
              listingId: safeListingId,
              title: item.title,
              category: item.cat,
              priceLabel: item.price,
            },
            ...prev,
          ]);
          showToast('Saved ✓');
        }
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}/saved/${safeListingId}`);
        } catch {
          showToast('Something went wrong. Please try again.');
        }
      }
      return;
    }

    setSavedItems((prev) => {
      const next = alreadySaved
        ? prev.filter((s) => s.listingId !== safeListingId)
        : [
            {
              listingId: safeListingId,
              title: item.title,
              category: item.cat,
              priceLabel: item.price,
            },
            ...prev,
          ];
      try {
        localStorage.setItem('outs11_saved', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    showToast(alreadySaved ? 'Removed' : 'Saved ✓');
  };

  const myAds = ownerAds.filter(
    (ad) =>
      !!user?.emailVerified &&
      ad.ownerId === user.uid &&
      !hiddenTrashIds.has(`adCampaigns:${ad.id}`)
  );
  const previews = myAds.filter(
    (ad) =>
      ad.moderationStatus === 'approved' &&
      (ad.paymentMode === 'razorpay_test' || ad.paymentMode === 'payu_test') &&
      ad.paymentStatus === 'sandbox_paid' &&
      ad.status === 'paused'
  );
  const payableAd = (ad: AdCampaignRecord) =>
    ad.ownerId === user?.uid &&
    ad.moderationStatus === 'approved' &&
    ad.status === 'approved_unpaid' &&
    (ad.paymentStatus ?? 'unpaid') === 'unpaid';

  useEffect(() => {
    if (!authReady || !user) return;
    const payuStatus = searchParams.get('payu_status');
    if (!payuStatus) return;

    const purpose = searchParams.get('purpose') as 'listing' | 'transaction' | 'ad' | null;
    const recordId = searchParams.get('recordId') || '';
    const txnid = searchParams.get('txnid') || undefined;

    let active = true;
    const run = async () => {
      try {
        if (purpose && recordId && (payuStatus === 'success' || payuStatus === 'pending')) {
          const verified = await verifyPayuPayment({
            purpose,
            recordId,
            txnid,
            getIdToken: () => user.getIdToken(),
          });
          if (!active) return;
          showToast(verified.status === 'pending' ? 'Payment verification pending. Allow up to 8 working hours. Do not pay again.' : verified.message);
          void refreshMarketplaceData();
        } else if (payuStatus === 'unconfigured') {
          showToast('PayU is not configured yet. Add PayU keys in Secrets to enable checkout.');
        } else if (payuStatus === 'failed') {
          showToast('PayU payment was not completed. Your draft is saved so you can retry safely.');
        } else {
          showToast('Check Payments & History before paying again. Allow up to 8 working hours for payment verification.');
        }
      } finally {
        if (typeof window !== 'undefined') {
          const clean = new URL(window.location.href);
          clean.searchParams.delete('payu_status');
          clean.searchParams.delete('purpose');
          clean.searchParams.delete('recordId');
          clean.searchParams.delete('txnid');
          window.history.replaceState({}, '', `${clean.pathname}${clean.search}${clean.hash}`);
        }
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [authReady, user, searchParams, refreshMarketplaceData, showToast]);

  const handlePayAd = async (ad: AdCampaignRecord) => {
    if (!user || payingAdId || !payableAd(ad)) return;
    if (!gatewayMode.payuConfigured) {
      showToast(
        gatewayMode.message ||
          'PayU is not configured yet. Add PAYU_MERCHANT_KEY and PAYU_MERCHANT_SALT in Secrets.'
      );
      return;
    }
    setPayingAdId(ad.id);
    try {
      const outcome = await startPayuCheckoutFlow({
        purpose: 'ad',
        recordId: ad.id,
        getIdToken: () => user.getIdToken(),
        onStatusChange: (_stage, message) => showToast(message),
      });
      if (!outcome.ok) {
        showToast(outcome.message);
        setPayingAdId(null);
      }
    } catch {
      showToast('Could not start PayU checkout. Please try again.');
      setPayingAdId(null);
    }
  };

  const buildReturnPath = useCallback(
    (overrides?: { module?: string; listing?: string; action?: string; ads?: string }) => {
      const qs = new URLSearchParams();
      const mod =
        overrides?.module ??
        (activeSection === 'task'
          ? 'Tasks'
          : activeSection === 'learn'
            ? 'Learn'
            : activeSection === 'partner'
              ? 'Partner'
              : activeSection === 'rent'
                ? 'Rent'
                : activeSection === 'ads'
                  ? 'Ads'
                  : '');
      if (mod) qs.set('module', mod);
      if (overrides?.listing) qs.set('listing', overrides.listing);
      if (overrides?.action) qs.set('action', overrides.action);
      if (overrides?.ads) qs.set('ads', overrides.ads);
      const qStr = qs.toString();
      return qStr ? `/dashboard?${qStr}` : '/dashboard';
    },
    [activeSection]
  );

  const requireSignIn = useCallback(
    (overrides?: { module?: string; listing?: string; action?: string; ads?: string }) => {
      const returnTo = buildReturnPath(overrides);
      router.push(`/login?next=${encodeURIComponent(returnTo)}`);
    },
    [buildReturnPath, router]
  );

  const openCreateWithAction = useCallback(
    (opt: { mode?: CreateActionMode; isAds?: boolean }) => {
      if (!user) {
        if (opt.isAds) {
          requireSignIn({ module: 'Ads', ads: '1' });
        } else if (opt.mode) {
          const mod =
            opt.mode === 'offer_tutoring' || opt.mode === 'request_learn'
              ? 'Learn'
              : opt.mode === 'find_partner' || opt.mode === 'offer_skills'
                ? 'Partner'
                : 'Tasks';
          requireSignIn({ module: mod, action: opt.mode });
        }
        return;
      }
      if (opt.isAds) {
        setAdsOpen(true);
        return;
      }
      if (opt.mode) {
        setEditingItem(null);
        setCreateMode(opt.mode);
        setCreateOpen(true);
      }
    },
    [requireSignIn, user]
  );

  const handleOpenListingById = useCallback(
    async (listingId: string) => {
      const local =
        allOpportunities.find((o) => o.id === listingId) ||
        myListings.find((o) => o.id === listingId);
      if (local) {
        setDetailItem(local);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'listings', listingId));
        if (snap.exists()) {
          setDetailItem(mapListingDoc(snap.id, snap.data()));
          return;
        }
      } catch {
        // ignore
      }
      showToast('Listing is unavailable or removed.');
    },
    [allOpportunities, mapListingDoc, myListings, showToast]
  );

  // Restore listing detail or create action after sign-in return (?listing=... or ?action=...)
  useEffect(() => {
    if (!authReady || handledDeepLinkRef.current) return;
    if (!initialListingParam && !initialActionParam) return;
    if (initialListingParam) {
      if (loadingFeed) return;
      handledDeepLinkRef.current = true;
      const timer = window.setTimeout(() => {
        void handleOpenListingById(initialListingParam);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    if (initialActionParam && user) {
      const allowedModes: CreateActionMode[] = [
        'post_task',
        'offer_tutoring',
        'request_learn',
        'offer_skills',
        'find_partner',
      ];
      if (allowedModes.includes(initialActionParam as CreateActionMode)) {
        handledDeepLinkRef.current = true;
        const mode = initialActionParam as CreateActionMode;
        const timer = window.setTimeout(() => {
          setEditingItem(null);
          setCreateMode(mode);
          setCreateOpen(true);
        }, 0);
        return () => window.clearTimeout(timer);
      }
    }
  }, [
    authReady,
    handleOpenListingById,
    initialActionParam,
    initialListingParam,
    loadingFeed,
    user,
  ]);

  const handleOpenChatForApplication = async (
    app: ApplicationRecord,
    ownerName = 'Listing Owner'
  ) => {
    if (!user) {
      showToast('Please sign in first to send a message.');
      return;
    }
    try {
      const ref = doc(db, 'conversations', 'apply_' + app.id);
      const found = await getDocs(
        query(
          collection(db, 'conversations'),
          where('participantIds', 'array-contains', user.uid),
          limit(60)
        )
      );
      if (!found.docs.some((s) => s.id === ref.id)) {
        await setDoc(ref, {
          applicationId: app.id,
          participantIds: [app.listingOwnerId, app.applicantId],
          participantNames: [ownerName.slice(0, 60), app.applicantName || firstName || 'Applicant'],
          listingId: app.listingId,
          title: app.listingTitle,
          lastMessageText: 'Conversation opened',
          blockedBy: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setDetailItem(null);
      setActiveConversationId(ref.id);
      setMessagesOpen(true);
    } catch {
      showToast('Could not open the discussion. Please try again.');
    }
  };

  const handleOpenChatForTx = async (tx: TransactionRecord) => {
    if (!user) return;
    try {
      const q = query(
        collection(db, 'conversations'),
        where('participantIds', 'array-contains', user.uid),
        limit(30)
      );
      const snap = await getDocs(q);
      const existing =
        snap.docs.find((d) => d.id === 'apply_' + tx.applicationId) ||
        snap.docs.find((d) => d.data().transactionId === tx.id);
      if (existing) {
        setActiveConversationId(existing.id);
      } else {
        const createdRef = await addDoc(collection(db, 'conversations'), {
          participantIds: tx.participantIds,
          participantNames: [tx.customerName, tx.providerName],
          listingId: tx.listingId,
          transactionId: tx.id,
          title: tx.title.slice(0, 120),
          lastMessageText: 'Conversation opened',
          blockedBy: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveConversationId(createdRef.id);
      }
      setActiveTx(null);
      setMessagesOpen(true);
    } catch {
      showToast('Something went wrong. Please try again.');
    }
  };

  const navigateSection = (sec: SectionKey) => {
    const modules: Record<SectionKey,string> = {
      dashboard:'', task:'Tasks', learn:'Learn', partner:'Partner', rent:'Rent', ads:'Ads',
      notifications:'Notifications', payments:'Payments', settings:'Settings',
    };
    const path = modules[sec] ? '/dashboard?module=' + modules[sec] : '/dashboard';
    if (location.pathname + location.search + location.hash !== path) {
      window.history.pushState(null, '', path);
    }
    if (sec !== 'ads') setAdsOpen(false);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0 });
  };

  const guideAction = (label: string, draft: string | AssistantDraftAction) => {
    if (typeof draft === 'object' && draft !== null) {
      if (draft.mode === 'create_ad') {
        navigateSection('ads');
        setAdsTab('create_ad');
        setAdsOpen(true);
        return;
      }
      setDraftText('');
      setGuideDraft({
        mode: draft.mode,
        title: draft.title,
        description: draft.description,
        budgetInr: draft.suggestedBudgetInr,
      });
      openCreateWithAction({ mode: draft.mode });
      return;
    }

    if (label === 'Messages') {
      setMessagesOpen(true);
    } else if (label === 'Profile') {
      setProfileModalOpen(true);
    } else if (label === 'Trash') {
      navigateSection('settings');
      setTimeout(() => document.getElementById('user-trash')?.click(), 60);
    } else if (label === 'Contact support') {
      location.assign('/contact#support');
    } else if (label === 'Create ad') {
      navigateSection('ads');
      setAdsTab('create_ad');
      setAdsOpen(true);
    } else if (['Draft task', 'Offer skills', 'Draft tutoring offer'].includes(label)) {
      setGuideDraft(null);
      setDraftText(draft.includes(':') ? draft.slice(draft.indexOf(':') + 1).trim() : '');
      openCreateWithAction({
        mode:
          label === 'Draft task'
            ? 'post_task'
            : label === 'Offer skills'
              ? 'offer_skills'
              : 'offer_tutoring',
      });
    } else if (label === 'Tasks') {
      navigateSection('task');
      setTaskTab('find_tasks');
    } else if (label === 'Learn') {
      navigateSection('learn');
      setLearnTab('find_tutors');
    } else if (label === 'Partner') {
      navigateSection('partner');
      setPartnerTab('find_partners');
    } else if (label === 'Rent') {
      navigateSection('rent');
    } else if (label === 'Orders') {
      navigateSection('payments');
    } else if (label === 'Applications') {
      navigateSection('task');
      setTaskTab('my_applications');
    } else {
      navigateSection('task');
      setTaskTab('my_tasks');
    }
  };

  // Live Notifications
  const liveNotifications = buildLiveNotifications({
    userId: user?.uid,
    studentVerificationStatus: profile?.studentVerificationStatus,
    transactions,
    myAds,
    myApplications,
    myListings,
  });

  const { readSet, unreadCount, markRead, markAllRead } = useReadNotifications(
    user?.uid,
    liveNotifications
  );

  const handleSelectNotification = (item: DashboardNotificationItem) => {
    if (item.target.kind === 'tx') {
      setActiveTx(item.target.tx);
    } else if (item.target.kind === 'listing') {
      setDetailItem(item.target.listing);
    } else if (item.target.kind === 'ad') {
      navigateSection('ads');
      setAdsTab('ad_status');
    } else if (item.target.kind === 'applications') {
      if (item.target.module === 'Tasks') {
        navigateSection('task');
        setTaskTab('my_applications');
      } else if (item.target.module === 'Learn') {
        navigateSection('learn');
        setLearnTab('my_learning');
      } else {
        navigateSection('partner');
        setPartnerTab('my_requests');
      }
    } else if (item.target.kind === 'profile') {
      setProfileModalOpen(true);
    }
  };

  // Filtered datasets per module
  const matches = useCallback(
    (...v: unknown[]) => v.join(' ').toLowerCase().includes(searchQuery.trim().toLowerCase()),
    [searchQuery]
  );

  const taskOpportunities = useMemo(() => filterFeedByModule('Tasks'), [filterFeedByModule]);
  const firstTask = taskTab === 'find_tasks' && !loadingFeed && !loadError &&
    !searchQuery.trim() && !nearCampusActive && !savedOnlyFilter && !taskOpportunities.some(item => !item.isSample);
  const learnOffers = useMemo(() => filterFeedByModule('Learn', 'offer'), [filterFeedByModule]);
  const learnAll = useMemo(() => filterFeedByModule('Learn'), [filterFeedByModule]);
  const partnerAll = useMemo(() => filterFeedByModule('Partner'), [filterFeedByModule]);
  const partnerRequests = useMemo(
    () => filterFeedByModule('Partner', 'request'),
    [filterFeedByModule]
  );

  const myTaskActive = myListings.filter(
    (x) =>
      x.cat === 'Tasks' &&
      !['draft', 'awaiting_payment', 'cancelled'].includes(x.status || '') &&
      matches(x.title, x.description, x.status)
  );
  const myTaskDrafts = myListings.filter(
    (x) =>
      x.cat === 'Tasks' &&
      ['draft', 'awaiting_payment', 'cancelled'].includes(x.status || '') &&
      matches(x.title, x.description, x.status)
  );
  const taskApps = myApplications.filter(
    (a) => a.category === 'Tasks' && matches(a.listingTitle, a.proposal, a.status)
  );
  const assignedTaskTx = transactions.filter(
    (t) =>
      t.category === 'Tasks' &&
      !TERMINAL_TX_STATES.has(t.state) &&
      matches(t.title, t.state, t.providerName, t.customerName)
  );
  const completedTaskTx = transactions.filter(
    (t) =>
      t.category === 'Tasks' &&
      TERMINAL_TX_STATES.has(t.state) &&
      matches(t.title, t.state)
  );
  const taskActivities = activities.filter(
    (a) => a.category === 'Tasks' && matches(a.title, a.note, a.status)
  );

  const myLearnListings = myListings.filter(
    (x) => x.cat === 'Learn' && matches(x.title, x.description, x.status)
  );
  const myLearningTx = transactions.filter(
    (t) => t.category === 'Learn' && t.customerId === user?.uid && matches(t.title, t.state)
  );
  const myTeachingTx = transactions.filter(
    (t) => t.category === 'Learn' && t.providerId === user?.uid && matches(t.title, t.state)
  );
  const learnApps = myApplications.filter(
    (a) => a.category === 'Learn' && matches(a.listingTitle, a.proposal, a.status)
  );

  const myPartnerListings = myListings.filter(
    (x) => x.cat === 'Partner' && matches(x.title, x.description, x.status)
  );
  const partnerApps = myApplications.filter(
    (a) => a.category === 'Partner' && matches(a.listingTitle, a.proposal, a.status)
  );
  const partnerTx = transactions.filter(
    (t) => t.category === 'Partner' && matches(t.title, t.state)
  );

  const shownAds = myAds.filter((ad) => matches(ad.title, ad.offerText, ad.status));

  const sectionLabel: Record<SectionKey, string> = {
    dashboard: 'Dashboard',
    task: 'Tasks',
    learn: 'Learn',
    partner: 'Partner',
    rent: 'Rent',
    ads: 'Ads',
    notifications: 'Notifications',
    payments: 'Payments & History',
    settings: 'Settings',
  };

  // Real Recent Activity strictly derived from user's own loaded data (zero invented items)
  const recentRealActivity = useMemo(() => {
    if (!user) return [];
    const rows: {
      id: string;
      title: string;
      meta: string;
      badge: string;
      accent: string;
      onClick: () => void;
    }[] = [];

    for (const tx of transactions.slice(0, 3)) {
      rows.push({
        id: `tx_${tx.id}`,
        title: tx.title,
        meta: `${tx.category} · ${formatInrFromPaise(tx.customerTotalPaise)}`,
        badge: tx.state,
        accent: '#6025E8',
        onClick: () => setActiveTx(tx),
      });
    }
    for (const app of myApplications.slice(0, 3)) {
      rows.push({
        id: `app_${app.id}`,
        title: app.listingTitle,
        meta: `${app.category} · Application`,
        badge: app.status,
        accent: '#4D7C0F',
        onClick: () => void handleOpenListingById(app.listingId),
      });
    }
    for (const l of myListings.slice(0, 3)) {
      rows.push({
        id: `lst_${l.id}`,
        title: l.title,
        meta: `${l.cat} · Your post`,
        badge: l.status === 'awaiting_payment' ? 'Unpaid' : l.status || 'Open',
        accent: '#C2410C',
        onClick: () => setDetailItem(l),
      });
    }
    for (const act of activities.slice(0, 3)) {
      rows.push({
        id: `act_${act.id}`,
        title: act.title,
        meta: `${act.category} · ${act.priceLabel}`,
        badge: act.status,
        accent: '#0369A1',
        onClick: () =>
          act.listingId ? void handleOpenListingById(act.listingId) : navigateSection('payments'),
      });
    }
    return rows.slice(0, 5);
  }, [activities, handleOpenListingById, myApplications, myListings, transactions, user]);

  const renderCardCover = (item: OpportunityItem) => {
    const visual = resolveListingVisual(item);
    if (visual.isUserUploaded) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={visual.src}
          alt={visual.alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-36 object-cover bg-[#EDE2FF]"
        />
      );
    }
    return <CampusImage src={visual.src} alt={visual.alt} className="w-full h-36" />;
  };

  const renderOpportunityCard = (item: OpportunityItem, accent: string) => {
    const isSaved = savedIds.has(sanitizeId(item.id));
    const quote = calculateCommissionQuote({
      module: item.cat,
      baseAmountPaise: item.baseAmountPaise,
    });
    const isOffer = item.listingMode === 'offer';
    const primaryPriceText = quote.isFree
      ? 'Free'
      : isOffer
        ? formatInrFromPaise(quote.baseAmountPaise)
        : `You earn ${formatInrFromPaise(quote.providerPayoutPaise)}`;
    const secondaryPriceText = quote.isFree
      ? '₹0 fee'
      : isOffer
        ? `Tutor earns ${formatInrFromPaise(quote.providerPayoutPaise)}`
        : `Listed ${formatInrFromPaise(quote.baseAmountPaise)}`;

    return (
      <motion.article
        key={item.id}
        onClick={() => setDetailItem(item)}
        whileHover={prefersReducedMotion ? undefined : { y: -2 }}
        transition={{ duration: 0.15 }}
        className="group rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] hover:shadow-[5px_5px_0_#191522] transition-shadow overflow-hidden flex flex-col justify-between cursor-pointer"
      >
        <div className="relative border-b-2 border-[#191522]">
          {renderCardCover(item)}
          {item.isSample && (
            <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-[#FFF9EE] border-2 border-[#191522] text-[#191522] text-[11px] font-extrabold">
              Example
            </span>
          )}
          <button
            type="button"
            onClick={(e) => void handleToggleSave(item, e)}
            aria-label={`Save ${item.title}`}
            className="absolute top-2.5 right-2.5 w-10 h-10 rounded-full bg-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-[#191522] grid place-items-center hover:bg-[#EDE2FF] cursor-pointer"
          >
            <Bookmark
              className={`w-4 h-4 ${isSaved ? 'fill-[#6025E8] text-[#6025E8]' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-bold text-[#4E465F] truncate">
              {item.subTag}
              {item.isSample ? ' · Example' : ''}
            </span>
            <span className="font-mono font-bold tabular-nums shrink-0 text-[#191522] px-2 py-0.5 rounded-md border border-[#191522]/25" style={{ backgroundColor: quote.isFree ? '#EDE2FF' : accent }}>
              {primaryPriceText}
            </span>
          </div>

          <h3 className="text-[15px] font-extrabold text-[#191522] line-clamp-1">{item.title}</h3>

          <div className="flex items-center justify-between gap-2 text-xs text-[#4E465F]">
            <span className="truncate font-medium">
              {item.cat === 'Partner' && parseParticipantsFromDeliverables(item.deliverables)
                ? `${item.avail} · ${parseParticipantsFromDeliverables(item.deliverables)} needed`
                : item.avail}
            </span>
            <span className="font-mono tabular-nums shrink-0 text-[11px] font-semibold">{secondaryPriceText}</span>
          </div>

          <div className="pt-2 border-t border-[#DDD2F0] flex items-center justify-between">
            <span className="font-extrabold text-xs inline-flex items-center gap-1 text-[#6025E8]">
              <span>{item.isSample ? 'View Example' : item.cta}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            {item.isSample && (
              <span className="text-[11px] font-medium text-[#6B6180]">Preview only</span>
            )}
          </div>
        </div>
      </motion.article>
    );
  };

  const renderOpportunityGrid = (
    items: OpportunityItem[],
    accent: string,
    emptyText: string,
    emptySubtitle?: string
  ) => {
    if (loadingFeed && items.length === 0) {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] overflow-hidden animate-pulse"
            >
              <div className="h-36 bg-[#EDE2FF]" />
              <div className="p-4 flex flex-col gap-2.5">
                <div className="h-3 w-20 bg-[#DDD2F0] rounded" />
                <div className="h-5 w-3/4 bg-[#DDD2F0] rounded" />
                <div className="h-3 w-1/2 bg-[#DDD2F0] rounded" />
              </div>
            </div>
          ))}
        </div>
      );
    }

    const liveItems = items.filter((i) => !i.isSample);
    const exampleItems = display.hideExamples ? [] : items.filter((i) => i.isSample);

    const filtered = Boolean(searchQuery.trim() || nearCampusActive || savedOnlyFilter ||
      (activeSection === 'partner' && partnerCategoryFilter !== 'All'));
    const emptyHeading = loadError ? 'Live posts unavailable' : searchQuery.trim()
      ? 'No matches for your search' : filtered ? 'No matches for these filters' : emptyText;
    if (firstTask && activeSection === 'task' && !items.length) return null;
    if (items.length === 0) {
      return (
        <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-8 text-center flex flex-col items-center gap-2.5">
          <p className="text-sm font-extrabold text-[#191522]">{emptyHeading}</p>
          {!filtered && !loadError && emptySubtitle && (
            <p className="text-xs font-medium text-[#4E465F] max-w-md">{emptySubtitle}</p>
          )}
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setNearCampusActive(false);
                setLocationHint('');
                setSavedOnlyFilter(false);
                setPartnerCategoryFilter('All');
              }}
              className="neo-btn mt-1 min-h-[42px] px-5 py-2 rounded-xl bg-[#6025E8] text-white font-bold text-xs cursor-pointer hover:bg-[#4A18C4]"
            ><ActionIcon label={"Clear Filters"}/>
              Clear Filters
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-6">
        {liveItems.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {liveItems.map((item) => renderOpportunityCard(item, accent))}
          </div>
        ) : firstTask && activeSection === 'task' ? null : (
          <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-6 flex flex-col gap-1">
            <p className="text-sm font-extrabold text-[#191522]">{emptyHeading}</p>
            <p className="text-xs font-medium text-[#4E465F]">
              {emptySubtitle ||
                'Try a different search or create a post to tell students what you need.'}
            </p>
          </div>
        )}

        {exampleItems.length > 0 && (
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-extrabold text-[#191522]">Example previews</h2>
              <span className="text-xs font-semibold text-[#4E465F]">Examples only · Applications closed</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {exampleItems.map((item) => renderOpportunityCard(item, accent))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderMyListingsList = (
    list: OpportunityItem[],
    accent: string,
    emptyText: string,
    createAction: { mode: CreateActionMode; label: string }
  ) => {
    if (list.length === 0) {
      return (
        <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-8 text-center flex flex-col items-center gap-3">
          <p className="text-sm font-bold text-[#191522]">{emptyText}</p>
          <button
            type="button"
            onClick={() => openCreateWithAction({ mode: createAction.mode })}
            className="neo-btn min-h-[44px] px-5 py-2 rounded-full text-[#191522] text-xs font-extrabold cursor-pointer"
            style={{ backgroundColor: accent }}
          ><ActionIcon label={createAction.label}/>
            {createAction.label}
          </button>
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {list.map((item) => {
          const refundBadge =
            item.fundingStatus === 'refund_processing'
              ? 'Refund processing'
              : item.fundingStatus === 'refunded'
                ? 'Refunded'
                : item.fundingStatus === 'sandbox_refunded'
                  ? 'Sandbox refunded'
                  : item.fundingStatus === 'dev_mock_refunded'
                    ? 'Dev refund recorded'
                    : null;
          return (
            <article
              key={item.id}
              onClick={() => setDetailItem(item)}
              className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] hover:shadow-[5px_5px_0_#191522] p-4 flex flex-col justify-between gap-3 cursor-pointer transition-shadow"
            >
              <div>
                <div className="flex items-center justify-between text-xs font-bold gap-2">
                  <span
                    className={`uppercase px-2 py-0.5 rounded-md border border-[#191522]/20 ${
                      item.status === 'cancelled'
                        ? 'bg-[#FEE2E2] text-[#7F1D1D]'
                        : 'text-[#191522]'
                    }`}
                    style={item.status === 'cancelled' ? undefined : { backgroundColor: accent }}
                  >
                    {item.cat} ·{' '}
                    {item.status === 'awaiting_payment'
                      ? 'Unpaid'
                      : item.status === 'cancelled'
                        ? 'Cancelled'
                        : item.status}
                  </span>
                  <span className="font-mono font-bold text-[#191522] shrink-0 tabular-nums">{item.price}</span>
                </div>
                <h3 className="text-base font-extrabold text-[#191522] mt-2">{item.title}</h3>
                {(item.fundingStatus === 'sandbox_paid' || item.fundingGateway === 'razorpay_test' || item.fundingGateway === 'payu_test') && (
                  <p className="text-[11px] font-bold text-[#92400E] mt-1 uppercase">
                    {item.fundingGateway === 'payu_test'
                      ? 'PayU Test Mode · Private'
                      : 'Legacy Test Record · Private'}
                  </p>
                )}
                {refundBadge && (
                  <p className="text-[11px] font-bold text-[#6025E8] mt-1">{refundBadge}</p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#DDD2F0]">
                {['draft', 'cancelled', 'awaiting_payment'].includes(item.status || '') ? (
                  <RemovePost
                    kind="listings"
                    id={item.id}
                    refresh={refreshMarketplaceData}
                    notify={showToast}
                  />
                ) : (
                  <span />
                )}
                <span className="text-xs font-extrabold text-[#6025E8]">
                  {item.status === 'awaiting_payment'
                    ? 'Test Checkout →'
                    : item.status === 'cancelled'
                      ? 'View Status →'
                      : 'Manage →'}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    );
  };

  const renderTransactionsList = (
    txList: TransactionRecord[],
    accent: string,
    emptyText: string
  ) => {
    if (txList.length === 0) {
      return (
        <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-8 text-center text-sm font-medium text-[#4E465F]">
          {emptyText}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {txList.map((tx) => (
          <div
            key={tx.id}
            onClick={() => setActiveTx(tx)}
            className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] hover:shadow-[5px_5px_0_#191522] p-4 flex flex-col gap-2.5 cursor-pointer transition-shadow"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md border border-[#191522]/25 text-[#191522]"
                style={{ backgroundColor: accent }}
              >
                {tx.state}
              </span>
              <span className="font-mono text-xs font-bold text-[#191522] tabular-nums">
                {formatInrFromPaise(tx.customerTotalPaise)}
              </span>
            </div>
            <h3 className="text-base font-extrabold text-[#191522]">{tx.title}</h3>
            <p className="text-xs font-medium text-[#4E465F]">
              {tx.customerName} ↔ {tx.providerName}
              {tx.paymentGateway === 'payu_test'
                ? ` · PayU Test (${tx.paymentStatus})`
                : tx.paymentGateway === 'razorpay_test'
                  ? ` · Legacy Test (${tx.paymentStatus})`
                  : ''}
            </p>
            <span className="text-xs font-extrabold text-[#6025E8]">
              Open Workspace →
            </span>
          </div>
        ))}
      </div>
    );
  };

  const renderApplicationsList = (
    apps: ApplicationRecord[],
    accent: string,
    emptyText: string
  ) => {
    if (apps.length === 0) {
      return (
        <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-8 text-center text-sm font-medium text-[#4E465F]">
          {emptyText}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {apps.map((app) => (
          <div
            key={app.id}
            className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-col justify-between gap-3"
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-bold gap-2">
                <span
                  className="uppercase px-2 py-0.5 rounded-md border border-[#191522]/25 text-[#191522]"
                  style={{ backgroundColor: accent }}
                >
                  {app.category} · {app.status}
                </span>
                <span className="font-mono font-bold text-[#191522] tabular-nums">
                  {formatInrFromPaise(app.proposedAmountPaise)}
                </span>
              </div>
              <h3 className="text-base font-extrabold text-[#191522]">{app.listingTitle}</h3>
              <p className="text-xs font-medium text-[#4E465F] line-clamp-3">{app.proposal}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DDD2F0]">
              <button
                type="button"
                onClick={() => void handleOpenListingById(app.listingId)}
                className="text-xs font-extrabold w-fit text-[#6025E8] hover:underline cursor-pointer"
              >
                View Post →
              </button>
              {!['rejected', 'withdrawn'].includes(app.status) && (
                <button
                  type="button"
                  onClick={() => void handleOpenChatForApplication(app)}
                  className="neo-btn min-h-[36px] px-3.5 py-1 rounded-full bg-[#EDE2FF] hover:bg-[#6025E8] hover:text-white text-[#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Message</span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderSearchBar = (accent: string, showSavedFilter = true) => (
    <div className="flex flex-wrap items-center gap-2.5">
      <label className="relative flex items-center flex-1 min-w-[210px] max-w-sm">
        <Search className="w-4 h-4 text-[#4E465F] absolute left-3.5 pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          aria-label={`Search ${sectionLabel[activeSection]}`}
          placeholder={`Search ${sectionLabel[activeSection]}...`}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border-2 border-[#191522] text-sm font-medium text-[#191522] placeholder:text-[#6B6180] shadow-[2px_2px_0_#191522] focus:outline-none focus:ring-2 focus:ring-[#6025E8]"
        />
      </label>

      <button
        type="button"
        onClick={handleToggleNearbyCampus}
        className={`neo-btn min-h-[44px] px-3.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
          nearCampusActive
            ? 'text-[#191522]'
            : 'bg-white text-[#191522] hover:bg-[#EDE2FF]'
        }`}
        style={nearCampusActive ? { backgroundColor: accent } : undefined}
      >
        <MapPin className="w-4 h-4" aria-hidden="true" />
        <span>{locationHint || 'Near campus'}</span>
      </button>

      {showSavedFilter && (
        <button
          type="button"
          onClick={() => setSavedOnlyFilter((v) => !v)}
          className={`neo-btn min-h-[44px] px-3.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
            savedOnlyFilter
              ? 'text-[#191522]'
              : 'bg-white text-[#191522] hover:bg-[#EDE2FF]'
          }`}
          style={savedOnlyFilter ? { backgroundColor: accent } : undefined}
        >
          <Bookmark className="w-4 h-4" aria-hidden="true" />
          <span>Saved</span>
        </button>
      )}

      {user && (
        <div className="ml-auto">
          <TrashBin refresh={refreshMarketplaceData} notify={showToast} />
        </div>
      )}
    </div>
  );

  const renderModuleActionPanel = (params: {
    heading: string;
    description: string;
    accent: string;
    primaryLabel: string;
    primaryOnClick: () => void;
    secondaryLabel: string;
    secondaryOnClick: () => void;
  }) => (
    <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex flex-col gap-1 min-w-0">
        <h2 className="font-display text-base sm:text-lg font-extrabold text-[#191522]">
          {params.heading}
        </h2>
        <p className="text-xs sm:text-sm font-medium text-[#4E465F]">{params.description}</p>
      </div>
      <div className="grid grid-cols-2 max-[390px]:grid-cols-1 gap-2.5 sm:flex sm:items-center sm:shrink-0">
        <button
          type="button"
          onClick={params.secondaryOnClick}
          className="neo-btn min-h-[44px] px-4 py-2 rounded-xl bg-[#FFF9EE] hover:bg-[#EDE2FF] text-[#191522] text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer"
        ><ActionIcon label={params.secondaryLabel}/>
          {params.secondaryLabel}
        </button>
        <button
          type="button"
          onClick={params.primaryOnClick}
          className="neo-btn min-h-[44px] px-4 py-2 rounded-xl text-[#191522] text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer"
          style={{ backgroundColor: params.accent }}
        ><ActionIcon label={params.primaryLabel}/>
          {params.primaryLabel}
        </button>
      </div>
    </div>
  );

  const renderSidebarContent = (isMobileDrawer = false) => {
    const showText = isMobileDrawer || !sidebarCollapsed;

    const topNavItems: {
      id: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      active: boolean;
      badge?: number;
      iconTint?: string;
      onClick: () => void;
    }[] = [
      {
        id: 'dashboard',
        label: 'Dashboard',
        icon: LayoutGrid,
        active: activeSection === 'dashboard',
        onClick: () => navigateSection('dashboard'),
      },
      {
        id: 'task',
        label: 'Tasks',
        icon: ListChecks,
        active: activeSection === 'task',
        iconTint: '#D6F64A',
        onClick: () => navigateSection('task'),
      },
      {
        id: 'learn',
        label: 'Learn',
        icon: GraduationCap,
        active: activeSection === 'learn',
        iconTint: '#75D5FF',
        onClick: () => navigateSection('learn'),
      },
      {
        id: 'partner',
        label: 'Partner',
        icon: Users,
        active: activeSection === 'partner',
        iconTint: '#FF91C8',
        onClick: () => navigateSection('partner'),
      },
      {
        id: 'rent',
        label: 'Rent',
        icon: Package,
        active: activeSection === 'rent',
        iconTint: '#EDE2FF',
        onClick: () => navigateSection('rent'),
      },
      {
        id: 'ads',
        label: 'Ads',
        icon: Megaphone,
        active: activeSection === 'ads',
        iconTint: '#FF8500',
        onClick: () => navigateSection('ads'),
      },
      ...(user
        ? [
            {
              id: 'messages',
              label: 'Messages',
              icon: MessageSquare,
              active: messagesOpen,
              onClick: () => {
                setMobileMenuOpen(false);
                setMessagesOpen(true);
              },
            },
            {
              id: 'notifications',
              label: 'Notifications',
              icon: Bell,
              active: activeSection === 'notifications',
              badge: unreadCount,
              onClick: () => navigateSection('notifications'),
            },
            {
              id: 'payments',
              label: 'Payments & History',
              icon: ReceiptText,
              active: activeSection === 'payments',
              onClick: () => navigateSection('payments'),
            },
          ]
        : []),
      {
        id: 'feedback',
        label: 'Feedback',
        icon: MessageSquarePlus,
        active: feedbackOpen,
        onClick: () => {
          setMobileMenuOpen(false);
          setFeedbackContext('sidebar');
          setFeedbackOpen(true);
        },
      },
      ...(user
        ? [
            {
              id: 'settings',
              label: 'Settings',
              icon: Settings,
              active: activeSection === 'settings',
              onClick: () => navigateSection('settings'),
            },
          ]
        : []),
    ];

    return (
      <div className="flex flex-col justify-between h-full gap-4">
        <div className="flex flex-col gap-4 min-h-0 overflow-y-auto pr-0.5">
          <div className={`flex items-center px-1 ${!showText ? 'justify-center' : 'justify-between'}`}>
            <BrandLogo href="/" size="md" variant="light" hideText={!showText} />
            {!isMobileDrawer ? (
              !sidebarCollapsed && (
                <button
                  type="button"
                  onClick={() => changeSidebar(true)}
                  aria-label="Collapse sidebar"
                  title="Collapse sidebar"
                  className="min-w-[36px] min-h-[36px] rounded-xl bg-[#FFF9EE] border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-[#FFF9EE] border-2 border-[#191522] text-[#191522] grid place-items-center cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
          </div>

          <nav className="flex flex-col gap-1.5" aria-label="Primary Sidebar Navigation">
            {topNavItems.map((nav) => {
              const Icon = nav.icon;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={nav.onClick}
                  title={nav.label}
                  className={`min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-xl font-bold text-sm transition-all cursor-pointer whitespace-nowrap border-2 ${
                    nav.active
                      ? 'bg-[#6025E8] text-white border-[#191522] shadow-[3px_3px_0_#191522]'
                      : 'border-transparent text-[#191522] hover:bg-[#EDE2FF] hover:border-[#191522]/25'
                  } ${!showText ? 'justify-center px-0' : ''}`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg grid place-items-center shrink-0 ${
                      nav.active
                        ? 'bg-white/20 text-white'
                        : nav.iconTint
                          ? 'border border-[#191522]/30 text-[#191522]'
                          : 'bg-[#FFF9EE] text-[#191522]'
                    }`}
                    style={!nav.active && nav.iconTint ? { backgroundColor: nav.iconTint } : undefined}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </span>
                  {showText && <span className="truncate flex-1 text-left">{nav.label}</span>}
                  {showText && typeof nav.badge === 'number' && nav.badge > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums border border-[#191522] ${
                        nav.active
                          ? 'bg-[#FF8500] text-[#191522]'
                          : 'bg-[#6025E8] text-white'
                      }`}
                    >
                      {nav.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Anchor Group: Trust immediately above Profile */}
        <div className="pt-3 border-t-2 border-[#DDD2F0] flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setTrustModalOpen(true);
            }}
            title="Trust"
            className={`min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-xl font-bold text-sm text-[#191522] hover:bg-[#EDE2FF] transition-colors cursor-pointer whitespace-nowrap ${
              !showText ? 'justify-center px-0' : ''
            }`}
          >
            <span className="w-7 h-7 rounded-lg bg-[#DCFCE7] border border-[#16A34A]/50 grid place-items-center shrink-0">
              <ShieldCheck className="w-4 h-4 shrink-0 text-[#15803D]" aria-hidden="true" />
            </span>
            {showText && <span>Trust</span>}
          </button>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                if (user) setProfileModalOpen(true);
                else requireSignIn();
              }}
              title="Profile"
              className={`min-h-[46px] flex-1 flex items-center gap-3 px-2.5 py-2 rounded-xl bg-[#FFF9EE] border-2 border-[#191522]/15 hover:border-[#191522] hover:bg-[#EDE2FF] min-w-0 text-left cursor-pointer transition-colors ${
                !showText ? 'justify-center px-0' : ''
              }`}
            >
              <span className="w-8 h-8 rounded-full bg-[#6025E8] border-2 border-[#191522] text-white grid place-items-center font-extrabold text-xs shrink-0">
                {user ? (firstName || 'ST').slice(0, 2).toUpperCase() : <User className="w-4 h-4" aria-hidden="true" />}
              </span>
              {showText && (
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-extrabold text-[#191522] truncate">
                    {user ? firstName : 'Profile'}
                  </span>
                  <span className="text-[11px] font-bold text-[#6025E8] truncate">
                    {user ? (isStudentVerified ? 'Verified ID' : 'Verify ID →') : 'Sign in →'}
                  </span>
                </div>
              )}
            </button>
            {showText && user && (
              <button
                type="button"
                onClick={() => logOut()}
                aria-label="Log out"
                title="Log out"
                className="min-w-[38px] min-h-[38px] rounded-xl text-[#4E465F] hover:text-[#DC2626] hover:bg-[#FEE2E2] border border-transparent hover:border-[#DC2626]/40 grid place-items-center cursor-pointer shrink-0 transition-colors"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div data-reduced={display.motion} className="outs-ui min-h-screen flex flex-col lg:flex-row bg-[#FFF9EE] text-[#191522]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex shrink-0 bg-white border-r-2 border-[#191522] p-4 flex-col h-screen sticky top-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-[#191522]/60 backdrop-blur-xs flex"
          onClick={() => setMobileMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <aside
            className="w-72 max-w-[85vw] bg-white border-r-2 border-[#191522] p-4 h-full flex flex-col shadow-[6px_0_0_#191522]"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Persistent Top Bar */}
        <header className="sticky top-0 z-30 bg-[#FFF9EE]/95 backdrop-blur-md border-b-2 border-[#191522] px-3 sm:px-4 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden min-w-[40px] min-h-[40px] rounded-xl bg-white border-2 border-[#191522] text-[#191522] grid place-items-center cursor-pointer shrink-0 shadow-[2px_2px_0_#191522]"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => changeSidebar(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="hidden lg:grid min-w-[40px] min-h-[40px] rounded-xl bg-white hover:bg-[#EDE2FF] border-2 border-[#191522] text-[#191522] place-items-center cursor-pointer shrink-0 shadow-[2px_2px_0_#191522] transition-colors"
              >
                <ChevronRight className="w-5 h-5" aria-hidden="true" />
              </button>
            )}
            <div className="lg:hidden min-w-0 overflow-hidden">
              <BrandLogo href="/" size="sm" variant="light" />
            </div>
            <span className="hidden lg:inline-flex font-display text-base font-extrabold text-[#191522] whitespace-nowrap">
              {sectionLabel[activeSection]}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Mobile Ask OUTS11 trigger tucked cleanly into top bar so it never covers content */}
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              aria-label="Ask OUTS11 Assistant"
              className="lg:hidden min-w-[40px] min-h-[40px] rounded-full bg-[#6025E8] border-2 border-[#191522] text-white grid place-items-center cursor-pointer shrink-0 shadow-[2px_2px_0_#191522]"
            >
              <Bot className="w-4 h-4" aria-hidden="true" />
            </button>

            {isAdmin && (
              <Link
                href="/admin"
                className="neo-btn min-h-[40px] px-3 py-1.5 rounded-full bg-[#FFE8CC] text-[#191522] font-extrabold text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5 text-[#C2410C]" aria-hidden="true" />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}

            {user && (
              <NotificationBell
                items={liveNotifications}
                readSet={readSet}
                unreadCount={unreadCount}
                onMarkRead={markRead}
                onMarkAllRead={markAllRead}
                onSelectNotification={handleSelectNotification}
                onViewAll={() => navigateSection('notifications')}
              />
            )}

            {!user && (
              <div className="hidden sm:flex items-center gap-2">
                <Link
                  href={`/login?next=${encodeURIComponent(buildReturnPath())}`}
                  className="neo-btn min-h-[40px] px-4 py-1.5 rounded-full bg-white text-[#191522] text-xs font-extrabold inline-flex items-center hover:bg-[#EDE2FF] whitespace-nowrap"
                >
                  Log In
                </Link>
                <Link
                  href={`/register?next=${encodeURIComponent(buildReturnPath())}`}
                  className="neo-btn min-h-[40px] px-4 py-1.5 rounded-full bg-[#191522] text-[#FFF9EE] text-xs font-extrabold inline-flex items-center hover:bg-[#6025E8] whitespace-nowrap"
                >
                  Sign Up
                </Link>
              </div>
            )}
          </div>
        </header>

        {/* Sponsored Header Ads only for signed-in users on main Dashboard when real/active ads exist */}
        {activeSection === 'dashboard' && user && (
          <HeaderAds ads={[...approvedAds, ...officialAds, ...previews]} />
        )}

        <style>{'.outs-ui[data-reduced=true] *, .outs-ui[data-reduced=true] *::before, .outs-ui[data-reduced=true] *::after {animation:none!important;transition:none!important;scroll-behavior:auto!important} main[data-compact=true], main[data-compact=true] section, main[data-compact=true] .grid {gap:0.75rem!important} main[data-compact=true] {padding-top:0.75rem}'}</style>
        <main data-compact={display.compact} className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 max-w-[1180px] w-full mx-auto flex flex-col gap-6">

          {loadError && (
            <div className="p-3.5 rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] text-[#7F1D1D] text-xs font-bold flex items-center justify-between gap-3 shadow-[3px_3px_0_#DC2626]">
              <span className="inline-flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{loadError}</span>
              </span>
              <button
                type="button"
                onClick={() => void refreshMarketplaceData()}
                className="min-h-[36px] px-3.5 rounded-xl bg-white border-2 border-[#7F1D1D] text-[#7F1D1D] font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* 1. VIBRANT COLOUR-BLOCKED 2x2 DASHBOARD HOME (Tasks, Learn, Partner, Ads) */}
          {activeSection === 'dashboard' && (
            <section className="flex flex-col gap-6">
              <div className="rounded-3xl bg-[#EDE2FF] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 relative overflow-hidden">
                <div className="flex flex-col gap-1.5 relative z-10">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[#6025E8]">
                    Your campus hub
                  </span>
                  <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#191522]">
                    {user ? `Welcome back, ${firstName || 'Student'}!` : 'Explore OUTS11'}
                  </h1>
                  <p className="text-sm font-medium text-[#4E465F] max-w-xl">
                    {user
                      ? 'Pick a colourful workspace below to earn, learn, connect, or promote on campus.'
                      : 'Browse campus tasks, peer tutoring, campus partners, rentals and ads. Sign in only when you are ready to act.'}
                  </p>
                </div>

                {user && !isStudentVerified && (
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(true)}
                    className="neo-btn relative z-10 min-h-[44px] px-5 py-2.5 rounded-full bg-[#FF8500] text-[#191522] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Verify ID</span>
                  </button>
                )}

                <span aria-hidden="true" className="hidden sm:block absolute -right-8 -top-8 w-28 h-28 rounded-full bg-[#6025E8]/15 border-2 border-[#191522]/15 pointer-events-none" />
                <span aria-hidden="true" className="hidden sm:block absolute right-24 -bottom-6 w-14 h-14 rounded-xl rotate-12 bg-[#FF8500]/30 border-2 border-[#191522]/15 pointer-events-none" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {MODULE_CARDS.map((card, idx) => {
                  const Icon = card.icon;
                  return (
                    <motion.button
                      key={card.id}
                      type="button"
                      onClick={() => navigateSection(card.id)}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: prefersReducedMotion ? 0 : idx * 0.03 }}
                      className={`neo-card neo-card-interactive group relative overflow-hidden p-6 sm:p-7 min-h-[156px] text-left flex flex-col justify-between gap-5 cursor-pointer ${card.surfaceClass}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute -right-7 -bottom-7 w-28 h-28 rounded-full pointer-events-none ${card.decoClass}`}
                      />
                      <span
                        aria-hidden="true"
                        className={`absolute right-14 top-4 w-6 h-6 rounded-md rotate-12 pointer-events-none ${card.decoClass}`}
                      />

                      <div className="flex items-start justify-between gap-4 relative z-10">
                        <span
                          className={`w-14 h-14 rounded-2xl grid place-items-center shrink-0 ${card.iconBoxClass}`}
                        >
                          <Icon className="w-7 h-7" aria-hidden="true" />
                        </span>
                        <span
                          className={`w-10 h-10 rounded-full grid place-items-center shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${card.arrowClass}`}
                        >
                          <ArrowUpRight className="w-5 h-5" aria-hidden="true" />
                        </span>
                      </div>

                      <div className="flex flex-col gap-1 min-w-0 relative z-10">
                        <span className={`font-display text-2xl sm:text-[26px] font-extrabold tracking-tight ${card.titleClass}`}>
                          {card.title}
                        </span>
                        <span className={`text-sm font-semibold ${card.taglineClass}`}>
                          {card.tagline}
                        </span>
                      </div>
                    </motion.button>
                  );
                })}

              </div>

              {/* Recent Activity — rendered ONLY when real user activity exists */}
              {recentRealActivity.length > 0 && (
                <div className="flex flex-col gap-3 pt-1">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-extrabold text-[#191522]">Recent Activity</h2>
                    <button
                      type="button"
                      onClick={() => navigateSection('payments')}
                      className="text-xs font-extrabold text-[#6025E8] hover:underline cursor-pointer"
                    >
                      View all →
                    </button>
                  </div>
                  <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] divide-y-2 divide-[#DDD2F0] overflow-hidden">
                    {recentRealActivity.map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        onClick={row.onClick}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#FFF9EE] transition-colors cursor-pointer"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="text-sm font-extrabold text-[#191522] truncate">
                            {row.title}
                          </span>
                          <span className="text-xs font-medium text-[#4E465F] truncate">{row.meta}</span>
                        </div>
                        <span
                          className="text-xs font-extrabold capitalize shrink-0"
                          style={{ color: row.accent }}
                        >
                          {row.badge}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 2. TASK MODULE */}
          {activeSection === 'task' && (
            <section className="flex flex-col gap-6">
              <div className="rounded-3xl bg-[#D6F64A] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => navigateSection('dashboard')}
                    className="neo-btn min-h-[40px] px-3.5 rounded-xl bg-white text-xs font-extrabold text-[#191522] hover:bg-[#FFF9EE] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Dashboard</span>
                  </button>
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
                      Tasks
                    </h1>
                    <p className="text-xs sm:text-sm font-semibold text-[#2D2A1F]">Work. Deliver. Earn.</p>
                  </div>
                </div>
                <span className="w-11 h-11 rounded-2xl bg-white border-2 border-[#191522] text-[#191522] grid place-items-center shrink-0">
                  <ListChecks className="w-6 h-6" aria-hidden="true" />
                </span>
              </div>

              {user && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {TASK_TABS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setTaskTab(t.id);
                        if (t.id === 'post_task') openCreateWithAction({ mode: 'post_task' });
                      }}
                      className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-all border-2 ${
                        taskTab === t.id
                          ? 'bg-[#D6F64A] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                          : 'bg-white border-[#191522]/25 text-[#4E465F] hover:border-[#191522] hover:text-[#191522]'
                      }`}
                    ><ActionIcon label={t.label}/>
                      {t.label}
                    </button>
                  ))}
                </div>
              )}

              {renderSearchBar('#D6F64A', taskTab === 'find_tasks')}

              {firstTask ? (
                <div className="rounded-2xl bg-white border-2 border-[#191522] p-5 flex flex-wrap items-center justify-between gap-4 shadow-[4px_4px_0_#191522]">
                  <div><h2 className="font-extrabold">What do you need help with?</h2>
                    <p className="text-sm">Need a reel edited, a poster designed or help building a website? Describe the work, set a budget and choose a deadline.</p></div>
                  <button type="button" className="neo-btn min-h-[44px] bg-[#D6F64A] font-bold rounded-xl px-4 border-2 border-[#191522]" onClick={() => openCreateWithAction({mode:'post_task'})}><ActionIcon label={"Post the first task"}/>Post the first task</button>
                </div>
              ) : renderModuleActionPanel({
                heading: 'Find work or get things done.',
                description: 'Find paid work or hire a student for design, coding, editing and more.',
                accent: '#D6F64A',
                secondaryLabel: 'Find Tasks',
                secondaryOnClick: () => setTaskTab('find_tasks'),
                primaryLabel: 'Post a Task',
                primaryOnClick: () => openCreateWithAction({ mode: 'post_task' }),
              })}

              {taskTab === 'find_tasks' &&
                renderOpportunityGrid(
                  taskOpportunities,
                  '#D6F64A',
                  'No live tasks posted yet.'
                )}

              {taskTab === 'post_task' && (
                <div className="rounded-3xl bg-[#F3FDB8] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-6 sm:p-8 flex flex-col gap-2">
                  <h2 className="font-display text-xl font-extrabold text-[#191522]">
                    Post a Campus Task
                  </h2>
                  <p className="text-sm font-medium text-[#2D2A1F] max-w-2xl">
                    Describe deliverables, budget (min ₹10), and deadline. Paid tasks publish after verified PayU checkout. The buyer fee is 5%.
                  </p>
                </div>
              )}

              {taskTab === 'my_tasks' &&
                renderMyListingsList(
                  myTaskActive,
                  '#D6F64A',
                  'No active tasks posted yet.',
                  { mode: 'post_task', label: 'Post a Task' }
                )}

              {taskTab === 'my_applications' &&
                renderApplicationsList(taskApps, '#D6F64A', 'No task applications yet.')}

              {taskTab === 'assigned_tasks' &&
                renderTransactionsList(
                  assignedTaskTx,
                  '#D6F64A',
                  'No assigned active tasks yet.'
                )}

              {taskTab === 'drafts' &&
                renderMyListingsList(
                  myTaskDrafts,
                  '#D6F64A',
                  'No unpaid drafts or cancelled tasks.',
                  { mode: 'post_task', label: 'Create Task Draft' }
                )}

              {taskTab === 'completed_tasks' && (
                <div className="flex flex-col gap-6">
                  {renderTransactionsList(
                    completedTaskTx,
                    '#D6F64A',
                    'No completed or settled tasks yet.'
                  )}
                  {taskActivities.length > 0 && (
                    <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-5 flex flex-col gap-3">
                      <h2 className="text-sm font-extrabold text-[#191522] uppercase">
                        Task Activity Log
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {taskActivities.map((act) => (
                          <div
                            key={act.id}
                            className="p-3 rounded-2xl bg-[#FFF9EE] border border-[#DDD2F0] text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#191522] truncate">{act.title}</span>
                              <span className="font-extrabold uppercase text-[#4D7C0F]">{act.status}</span>
                            </div>
                            {act.note && <p className="text-[#4E465F] mt-1">{act.note}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 3. LEARN MODULE */}
          {activeSection === 'learn' && (
            <section className="flex flex-col gap-6">
              <div className="rounded-3xl bg-[#75D5FF] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => navigateSection('dashboard')}
                    className="neo-btn min-h-[40px] px-3.5 rounded-xl bg-white text-xs font-extrabold text-[#191522] hover:bg-[#FFF9EE] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Dashboard</span>
                  </button>
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
                      Learn
                    </h1>
                    <p className="text-xs sm:text-sm font-semibold text-[#1A2B36]">
                      Learn it. Teach it. Student-to-student tutoring.
                    </p>
                  </div>
                </div>
                <span className="w-11 h-11 rounded-2xl bg-white border-2 border-[#191522] text-[#191522] grid place-items-center shrink-0">
                  <GraduationCap className="w-6 h-6" aria-hidden="true" />
                </span>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {(user
                  ? LEARN_TABS
                  : LEARN_TABS.filter((t) => ['find_tutors', 'learn_skill'].includes(t.id))
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setLearnTab(t.id)}
                    className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-all border-2 ${
                      learnTab === t.id
                        ? 'bg-[#75D5FF] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                        : 'bg-white border-[#191522]/25 text-[#4E465F] hover:border-[#191522] hover:text-[#191522]'
                    }`}
                  ><ActionIcon label={t.label}/>
                    {t.label}
                  </button>
                ))}
              </div>

              {renderSearchBar('#75D5FF', learnTab === 'find_tutors' || learnTab === 'learn_skill')}

              {renderModuleActionPanel({
                heading: 'Learn something. Teach something.',
                description: 'Learn Python, practise for interviews or teach a skill. Request a lesson or set your hourly rate.',
                accent: '#75D5FF',
                secondaryLabel: 'Find a Tutor',
                secondaryOnClick: () => setLearnTab('find_tutors'),
                primaryLabel: 'Offer Tutoring',
                primaryOnClick: () => openCreateWithAction({ mode: 'offer_tutoring' }),
              })}

              {learnTab === 'learn_skill' && (
                <div className="flex flex-col gap-5">
                  {renderOpportunityGrid(
                    learnOffers,
                    '#75D5FF',
                    'No live student tutoring offers yet.'
                  )}
                </div>
              )}

              {learnTab === 'teach_skill' && (
                <div className="rounded-3xl bg-[#DCF4FF] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-6 sm:p-8 flex flex-col gap-2">
                  <h2 className="font-display text-xl font-extrabold text-[#191522]">
                    Teach a Skill (₹0 to List)
                  </h2>
                  <p className="text-sm font-medium text-[#1A2B36] max-w-2xl">
                    List your peer tutoring offer for ₹0 upfront. Learners pay +5% when booking, and you receive 95% after completion. Live sessions support Google Meet links inside Orders.
                  </p>
                </div>
              )}

              {learnTab === 'find_tutors' &&
                renderOpportunityGrid(
                  learnAll,
                  '#75D5FF',
                  'No live student tutors or learning requests yet.'
                )}

              {learnTab === 'my_learning' && (
                <div className="flex flex-col gap-6">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#191522] uppercase mb-3">
                      My Learning Sessions
                    </h2>
                    {renderTransactionsList(myLearningTx, '#75D5FF', 'No active learning sessions.')}
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#191522] uppercase mb-3">
                      My Learn Applications
                    </h2>
                    {renderApplicationsList(learnApps, '#75D5FF', 'No learning applications yet.')}
                  </div>
                </div>
              )}

              {learnTab === 'my_teaching' && (
                <div className="flex flex-col gap-6">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#191522] uppercase mb-3">
                      Sessions I Am Teaching
                    </h2>
                    {renderTransactionsList(myTeachingTx, '#75D5FF', 'No booked teaching sessions yet.')}
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#191522] uppercase mb-3">
                      My Teaching Offers
                    </h2>
                    {renderMyListingsList(
                      myLearnListings.filter((l) => l.listingMode === 'offer'),
                      '#75D5FF',
                      'You have not published a tutoring offer yet.',
                      { mode: 'offer_tutoring', label: 'Teach a Skill' }
                    )}
                  </div>
                </div>
              )}

              {learnTab === 'manage_learn' &&
                renderMyListingsList(
                  myLearnListings,
                  '#75D5FF',
                  'No Learn listings yet.',
                  { mode: 'offer_tutoring', label: 'Create Learn Listing' }
                )}
            </section>
          )}

          {/* 4. PARTNER MODULE */}
          {activeSection === 'partner' && (
            <section className="flex flex-col gap-6">
              <div className="rounded-3xl bg-[#FF91C8] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => navigateSection('dashboard')}
                    className="neo-btn min-h-[40px] px-3.5 rounded-xl bg-white text-xs font-extrabold text-[#191522] hover:bg-[#FFF9EE] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Dashboard</span>
                  </button>
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
                      Partner
                    </h1>
                    <p className="text-xs sm:text-sm font-semibold text-[#3A192A]">
                      Find people who share your interests.
                    </p>
                  </div>
                </div>
                <span className="w-11 h-11 rounded-2xl bg-white border-2 border-[#191522] text-[#191522] grid place-items-center shrink-0">
                  <Users className="w-6 h-6" aria-hidden="true" />
                </span>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {(user
                  ? PARTNER_TABS
                  : PARTNER_TABS.filter((t) => ['find_partners', 'find_team'].includes(t.id))
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPartnerTab(t.id)}
                    className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-all border-2 ${
                      partnerTab === t.id
                        ? 'bg-[#FF91C8] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                        : 'bg-white border-[#191522]/25 text-[#4E465F] hover:border-[#191522] hover:text-[#191522]'
                    }`}
                  ><ActionIcon label={t.label}/>
                    {t.label}
                  </button>
                ))}
              </div>

              {renderSearchBar(
                '#FF91C8',
                partnerTab === 'find_partners' || partnerTab === 'find_team'
              )}

              {(partnerTab === 'find_partners' || partnerTab === 'find_team') && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter partner categories">
                  {(['All', ...PARTNER_CATEGORIES] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setPartnerCategoryFilter(cat)}
                      className={`min-h-[36px] px-3 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer border-2 transition-colors ${
                        partnerCategoryFilter === cat
                          ? 'bg-[#191522] text-white border-[#191522]'
                          : 'bg-white text-[#191522] border-[#191522]/20 hover:border-[#191522] hover:bg-[#FFE0EF]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}

              {renderModuleActionPanel({
                heading: 'Better together.',
                description: 'Find a study buddy, plan a trip or movie, build a team or offer your skills.',
                accent: '#FF91C8',
                secondaryLabel: 'Offer My Skills',
                secondaryOnClick: () => openCreateWithAction({ mode: 'offer_skills' }),
                primaryLabel: 'Find a Partner',
                primaryOnClick: () => openCreateWithAction({ mode: 'find_partner' }),
              })}

              {partnerTab === 'find_partners' &&
                renderOpportunityGrid(
                  partnerAll,
                  '#FF91C8',
                  'No partner requests yet.',
                  'Be the first to find someone for your next activity, project or adventure.'
                )}

              {partnerTab === 'find_team' &&
                renderOpportunityGrid(
                  partnerRequests,
                  '#FF91C8',
                  'No partner requests yet.',
                  'Be the first to find someone for your next activity, project or adventure.'
                )}

              {partnerTab === 'post_req' && (
                <div className="rounded-3xl bg-[#FFE0EF] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-6 sm:p-8 flex flex-col gap-2">
                  <h2 className="font-display text-2xl font-extrabold text-[#191522]">
                    Find a Partner or Offer Your Skills
                  </h2>
                  <p className="text-sm font-medium text-[#3A192A] max-w-2xl">
                    Connect for movies, treks, sports, study prep, hackathons, and campus activities for ₹0. Paid rates apply only to eligible skill services (5% buyer + 5% performer fee).
                  </p>
                </div>
              )}

              {partnerTab === 'my_requests' && (
                <div className="flex flex-col gap-6">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#191522] uppercase mb-3">
                      My Partner Posts &amp; Drafts
                    </h2>
                    {renderMyListingsList(
                      myPartnerListings,
                      '#FF91C8',
                      'No Partner posts created yet.',
                      { mode: 'find_partner', label: 'Post a Partner Request' }
                    )}
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#191522] uppercase mb-3">
                      Applications Sent
                    </h2>
                    {renderApplicationsList(partnerApps, '#FF91C8', 'No Partner applications yet.')}
                  </div>
                </div>
              )}

              {partnerTab === 'manage_partner' &&
                renderTransactionsList(
                  partnerTx,
                  '#FF91C8',
                  'No active or past Partner collaborations yet.'
                )}
            </section>
          )}

          {/* 4b. RENT MODULE */}
          {activeSection === 'rent' && (
            <RentModule
              onBack={() => navigateSection('dashboard')}
              onOpenVerify={() => setProfileModalOpen(true)}
            />
          )}

          {/* 5. ADS MODULE */}
          {activeSection === 'ads' && (
            <section className="flex flex-col gap-6">
              <div className="rounded-3xl bg-[#FF8500] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => navigateSection('dashboard')}
                    className="neo-btn min-h-[40px] px-3.5 rounded-xl bg-white text-xs font-extrabold text-[#191522] hover:bg-[#FFF9EE] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Dashboard</span>
                  </button>
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
                      Ads
                    </h1>
                    <p className="text-xs sm:text-sm font-semibold text-[#331B00]">
                      Promote your skills, events, or student startup on the campus header.
                    </p>
                  </div>
                </div>
                <span className="w-11 h-11 rounded-2xl bg-white border-2 border-[#191522] text-[#191522] grid place-items-center shrink-0">
                  <Megaphone className="w-6 h-6" aria-hidden="true" />
                </span>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {ADS_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAdsTab(t.id)}
                    className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-all border-2 ${
                      adsTab === t.id
                        ? 'bg-[#FF8500] text-[#191522] border-[#191522] shadow-[2px_2px_0_#191522]'
                        : 'bg-white border-[#191522]/25 text-[#4E465F] hover:border-[#191522] hover:text-[#191522]'
                    }`}
                  ><ActionIcon label={t.label}/>
                    {t.label}
                  </button>
                ))}
              </div>

              {renderSearchBar('#FF8500', false)}

              {renderModuleActionPanel({
                heading: 'Get noticed on campus.',
                description: 'Reach students with a sponsored banner for your event, club or service. Submit it for review and pay after approval.',
                accent: '#FF8500',
                secondaryLabel: 'Browse Ads',
                secondaryOnClick: () => setAdsTab('browse_ads'),
                primaryLabel: 'Create an Ad',
                primaryOnClick: () => openCreateWithAction({ isAds: true }),
              })}

              {adsTab === 'browse_ads' && (
                <div className="flex flex-col gap-5">
                  <HeaderAds ads={[...approvedAds, ...officialAds, ...previews]} />
                  {[...approvedAds, ...officialAds, ...previews].length === 0 ? (
                    <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-8 text-center text-sm font-medium text-[#4E465F]">
                      {searchQuery.trim() ? 'No matches for your search' : 'No live sponsored campus ads active right now.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[...approvedAds, ...officialAds, ...previews].map((ad) => (
                        <div
                          key={ad.id}
                          className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-col gap-2"
                        >
                          <span className="text-xs font-extrabold uppercase text-[#191522] bg-[#FFE8CC] px-2 py-0.5 rounded-md w-fit border border-[#191522]/20">
                            {ad.official
                              ? 'OUTS11 · Official'
                              : ad.paymentMode === 'razorpay_test' || ad.paymentMode === 'payu_test'
                                ? ad.paymentMode === 'payu_test'
                                  ? 'PayU Test Preview'
                                  : 'Private Test Preview'
                                : 'Live · Sponsored'}
                          </span>
                          <h3 className="text-base font-extrabold text-[#191522]">{ad.title}</h3>
                          <p className="text-xs font-medium text-[#4E465F]">{ad.offerText}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {adsTab === 'create_ad' && (
                <div className="rounded-3xl bg-[#FFE8CC] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-6 sm:p-8 flex flex-col gap-2">
                  <h2 className="font-display text-2xl font-extrabold text-[#191522]">
                    Create a Campus Banner Ad
                  </h2>
                  <p className="text-sm font-medium text-[#331B00] max-w-2xl">
                    Upload one 4:1 wide image or video (e.g. 1600 × 400 px). Pricing is ₹100/day + 18% GST, payable only after moderator approval. Test payments unlock a private header preview.
                  </p>
                </div>
              )}

              {(adsTab === 'my_ads' || adsTab === 'ad_status' || adsTab === 'manage_ads') && (
                <>
                  {shownAds.length === 0 ? (
                    <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-8 text-center flex flex-col items-center gap-2">
                      <p className="text-sm font-bold text-[#191522]">No ad campaigns yet.</p>
                      <p className="text-xs font-medium text-[#4E465F]">
                        Use Create an Ad above to submit your campus banner for review.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {shownAds.map((ad) => {
                        const isLive =
                          ad.moderationStatus === 'approved' &&
                          ad.status === 'active' &&
                          (ad.paymentMode === 'razorpay_live' || ad.paymentMode === 'payu_live') &&
                          ad.paymentStatus === 'verified';
                        const canPay = payableAd(ad);
                        const statusText =
                          ad.moderationStatus === 'pending'
                            ? 'In review · Pay after approval'
                            : ad.moderationStatus === 'rejected'
                              ? 'Rejected'
                              : isLive
                                ? 'Live · Sponsored'
                                : canPay
                                  ? 'Payment required · Not published'
                                  : ad.paymentStatus === 'refunded'
                                    ? 'Refunded · Not published'
                                    : previews.some((p) => p.id === ad.id)
                                      ? 'Test paid · Private preview'
                                      : 'Not published';
                        const statusClass = isLive
                          ? 'bg-[#DCFCE7] text-[#14532D]'
                          : ad.moderationStatus === 'rejected'
                            ? 'bg-[#FEE2E2] text-[#7F1D1D]'
                            : canPay || ad.moderationStatus === 'pending'
                              ? 'bg-[#FEF3C7] text-[#78350F]'
                              : 'bg-[#EDE2FF] text-[#191522]';

                        return (
                          <div
                            key={ad.id}
                            className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-col justify-between gap-3"
                          >
                            <div>
                              <div className="flex items-center justify-between text-xs font-bold gap-2">
                                <span className={`uppercase px-2 py-0.5 rounded-md ${statusClass}`}>
                                  {statusText}
                                </span>
                                <span className="font-mono font-bold text-[#191522] tabular-nums shrink-0">
                                  {formatInrFromPaise(ad.totalPaise)}
                                </span>
                              </div>
                              <h3 className="text-base font-extrabold text-[#191522] mt-2">{ad.title}</h3>
                              <p className="text-xs font-medium text-[#4E465F] mt-0.5">
                                {ad.days} day{ad.days === 1 ? '' : 's'} · {ad.offerText}
                              </p>
                              {ad.moderationNote && (
                                <p className="text-xs font-semibold text-[#DC2626] mt-1">{ad.moderationNote}</p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DDD2F0]">
                              {canPay && (
                                <button
                                  type="button"
                                  disabled={payingAdId === ad.id}
                                  onClick={() => void handlePayAd(ad)}
                                  className={
                                    gatewayMode.payuConfigured
                                      ? 'min-h-[40px] px-4 py-2 rounded-full bg-[#6025E8] border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-white text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-[#4F1CC7] disabled:opacity-60 cursor-pointer'
                                      : 'min-h-[40px] px-4 py-2 rounded-full bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer'
                                  }
                                >
                                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>
                                    {payingAdId === ad.id
                                      ? 'Redirecting...'
                                      : gatewayMode.payuConfigured
                                        ? gatewayMode.mode === 'payu_test'
                                          ? 'Pay via PayU (Test)'
                                          : 'Pay via PayU'
                                        : 'PayU Not Configured'}
                                  </span>
                                </button>
                              )}
                              {ad.status === 'rejected' && (
                                <RemovePost
                                  kind="adCampaigns"
                                  id={ad.id}
                                  refresh={refreshMarketplaceData}
                                  notify={showToast}
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* 6. NOTIFICATIONS VIEW */}
          {activeSection === 'notifications' && (
            <NotificationsSection
              items={liveNotifications}
              readSet={readSet}
              unreadCount={unreadCount}
              isSignedIn={Boolean(user)}
              onSignIn={() => void signInGoogle().catch(() => {})}
              onMarkRead={markRead}
              onMarkAllRead={markAllRead}
              onSelectNotification={handleSelectNotification}
            />
          )}

          {/* 7. PAYMENTS & TRANSACTION HISTORY VIEW */}
          {activeSection === 'payments' && (
            <section className="flex flex-col gap-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
                    Payments &amp; Transaction History
                  </h1>
                  <p className="text-sm font-medium text-[#4E465F]">
                    {gatewayMode.payuConfigured
                      ? gatewayMode.mode === 'payu_test'
                        ? 'PayU Test Mode active (sandbox only) · Read-only legacy history retained · 5% customer + 5% performer fee.'
                        : 'PayU Live Payments active · Read-only legacy history retained · 5% customer + 5% performer fee.'
                      : 'Add PayU keys in Secrets to enable checkout · Read-only history retained · 5% customer + 5% performer fee.'}
                  </p>
                </div>
                <span
                  className={
                    gatewayMode.payuConfigured
                      ? gatewayMode.mode === 'payu_test'
                        ? 'text-xs font-extrabold uppercase px-3 py-1.5 rounded-xl bg-[#EDE2FF] border-2 border-[#6025E8] text-[#191522]'
                        : 'text-xs font-extrabold uppercase px-3 py-1.5 rounded-xl bg-[#DCFCE7] border-2 border-[#16A34A] text-[#14532D]'
                      : 'text-xs font-extrabold uppercase px-3 py-1.5 rounded-xl bg-[#FEF3C7] border-2 border-[#D97706] text-[#78350F]'
                  }
                >
                  {gatewayMode.payuConfigured
                    ? gatewayMode.mode === 'payu_test'
                      ? 'PayU Test Mode'
                      : 'PayU Live'
                    : 'PayU Not Configured'}
                </span>
              </div>

              {user && myAds.filter(payableAd).length > 0 && (
                <div className="flex flex-col gap-3">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#92400E]">
                    Approved Ads Awaiting Payment (Not Published)
                  </h2>
                  {myAds.filter(payableAd).map((ad) => (
                    <div
                      key={ad.id}
                      className="rounded-2xl bg-[#FFE8CC] border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-extrabold text-[#191522]">{ad.title}</p>
                        <p className="text-xs font-medium text-[#331B00]">
                          {ad.days} days · Total {formatInrFromPaise(ad.totalPaise)} (includes 18% GST)
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={payingAdId === ad.id}
                        onClick={() => void handlePayAd(ad)}
                        className={
                          gatewayMode.payuConfigured
                            ? 'min-h-[40px] px-4 py-2 rounded-full bg-[#6025E8] border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-white text-xs font-extrabold inline-flex items-center gap-1.5 hover:bg-[#4F1CC7] disabled:opacity-60 cursor-pointer'
                            : 'min-h-[40px] px-4 py-2 rounded-full bg-[#FEF3C7] border-2 border-[#D97706] text-[#92400E] text-xs font-extrabold inline-flex items-center cursor-pointer'
                        }
                      ><ActionIcon label={'PayU Not Configured'}/>
                        {payingAdId === ad.id
                          ? 'Redirecting...'
                          : gatewayMode.payuConfigured
                            ? gatewayMode.mode === 'payu_test'
                              ? 'Pay via PayU (Test)'
                              : 'Pay via PayU'
                            : 'PayU Not Configured'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#4E465F] mb-3">
                  Student orders ({transactions.length})
                </h2>
                {renderTransactionsList(
                  transactions,
                  '#EDE2FF',
                  'No student orders yet. Test checkouts and listing activity are recorded separately.'
                )}
              </div>

              {activities.length > 0 && (
                <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-5 flex flex-col gap-3">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#6025E8]">
                    Listing activity &amp; test checkouts ({activities.length})
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activities.map((act) => (
                      <div
                        key={act.id}
                        className="p-3.5 rounded-2xl bg-[#FFF9EE] border border-[#DDD2F0] flex flex-col gap-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#191522] truncate">{act.title}</span>
                          <span className="font-mono font-bold text-[#6025E8] tabular-nums">{act.priceLabel}</span>
                        </div>
                        <span className="text-[11px] font-bold uppercase text-[#4E465F]">
                          {act.category} · {act.status}{/payu_test/i.test(act.note || '') ? ' · PayU Test Mode' : /razorpay_test|test mode|sandbox/i.test(act.note || '') ? ' · Historical test record' : ''}
                        </span>
                        {act.note && <p className="text-[#4E465F]">{act.note}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 8. SETTINGS VIEW */}
          {activeSection === 'settings' && (
            <section className="flex flex-col gap-6">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
                  Settings
                </h1>
                <p className="text-sm font-medium text-[#4E465F]">
                  Campus goals, saved bookmarks, deleted posts recovery, and policies.
                </p>
              </div>

              <fieldset className="rounded-3xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5">
                <legend className="px-3 rounded-full border-2 border-[#191522] bg-[#D6F64A] font-bold">Display on this device</legend>
                {([['compact', 'Compact dashboard'], ['motion', 'Reduce animations'], ['hideExamples', 'Hide example listings']] as const).map(([key,label]) => (
                  <label key={key} className="flex items-center justify-between py-3 font-bold cursor-pointer">
                    {label}
                    <input className="w-6 h-6 accent-[#6025E8]" type="checkbox" checked={display[key]} onChange={()=>{
                      const next = {...display, [key]: !display[key]};
                      setDisplay(next);
                      try { localStorage.setItem(prefKey, JSON.stringify(next)); } catch { showToast('Preference applied for this session only.'); }
                    }}/>
                  </label>
                ))}
              </fieldset>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-3xl bg-[#EDE2FF] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-extrabold text-[#191522]">Campus Goals</h2>
                    <p className="text-xs font-medium text-[#4E465F] mt-1">
                      Current goals:{' '}
                      {goals.length > 0 ? goals.join(', ') : 'Not customized yet'}
                    </p>
                  </div>
                  <Link
                    href="/onboarding"
                    className="neo-btn min-h-[44px] px-5 py-2 rounded-full bg-[#6025E8] text-white text-xs font-extrabold w-fit inline-flex items-center gap-1.5"
                  >
                    <span>Update Goals</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 flex flex-col justify-between gap-4">
                  <div>
                    <h2 className="font-display text-lg font-extrabold text-[#191522]">
                      Trash &amp; Deleted Posts
                    </h2>
                    <p className="text-xs font-medium text-[#4E465F] mt-1">
                      Restore removed posts or ads within 30 days, or delete forever.
                    </p>
                  </div>
                  <div className="w-fit">
                    <TrashBin refresh={refreshMarketplaceData} notify={showToast} />
                  </div>
                </div>
              </div>

              <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-extrabold text-[#191522]">Saved Bookmarks</h2>
                  <span className="font-mono text-xs font-bold text-[#6025E8] tabular-nums">
                    {savedItems.length}
                  </span>
                </div>
                {savedItems.length === 0 ? (
                  <p className="text-xs font-medium text-[#4E465F]">
                    Bookmark items in Task, Learn, or Partner to keep them handy here.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {savedItems.map((saved) => (
                      <div
                        key={saved.listingId}
                        className="p-3.5 rounded-2xl bg-[#FFF9EE] border-2 border-[#191522]/15 flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => void handleOpenListingById(saved.listingId)}
                          className="font-bold text-[#191522] hover:text-[#6025E8] truncate text-left cursor-pointer flex-1 min-w-0"
                        >
                          {saved.title}
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-[#6025E8] tabular-nums">
                            {saved.priceLabel}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${saved.title} from bookmarks`}
                            onClick={async () => {
                              const ok = await confirm({
                                title: 'Remove Bookmark?',
                                message: `Remove "${saved.title}" from your saved bookmarks?`,
                                confirmLabel: 'Remove',
                                cancelLabel: 'Keep',
                                tone: 'danger',
                              });
                              if (!ok) return;
                              if (user?.emailVerified) {
                                const uid = sanitizeId(user.uid);
                                await deleteDoc(doc(db, 'users', uid, 'saved', saved.listingId)).catch(() => {});
                              }
                              setSavedItems((prev) => {
                                const next = prev.filter((s) => s.listingId !== saved.listingId);
                                if (!user) {
                                  try {
                                    localStorage.setItem('outs11_saved', JSON.stringify(next));
                                  } catch {
                                    // ignore
                                  }
                                }
                                return next;
                              });
                              showToast('Removed from Saved');
                            }}
                            className="p-1.5 rounded-lg bg-white border border-[#DDD2F0] hover:bg-[#FEE2E2] hover:border-[#DC2626] text-[#4E465F] hover:text-[#DC2626] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-3xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4 text-xs font-extrabold text-[#4E465F]">
                  <Link href="/contact#support" className="text-[#6025E8] hover:underline inline-flex items-center gap-1">
                    <span>Support Desk</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                  <Link href="/terms" className="hover:text-[#191522] underline">
                    Terms &amp; Conditions
                  </Link>
                  <Link href="/privacy" className="hover:text-[#191522] underline">
                    Privacy Policy
                  </Link>
                  <Link href="/refund-policy" className="hover:text-[#191522] underline">
                    Refund Policy
                  </Link>
                </div>
                {user && (
                  <button
                    type="button"
                    onClick={() => logOut()}
                    className="min-h-[40px] px-4 py-2 rounded-full bg-[#FEE2E2] border-2 border-[#DC2626] text-[#7F1D1D] text-xs font-extrabold cursor-pointer"
                  ><ActionIcon label={"Sign Out"}/>
                    Sign Out
                  </button>
                )}
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t-2 border-[#191522] h-16 px-2 grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={() => navigateSection('dashboard')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
            activeSection === 'dashboard' ? 'text-[#6025E8] bg-[#EDE2FF]' : 'text-[#4E465F]'
          }`}
        >
          <Home className="w-5 h-5" aria-hidden="true" />
          <span className="font-extrabold text-[11px]">Home</span>
        </button>

        <button
          type="button"
          onClick={() => navigateSection('task')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
            activeSection === 'task' ? 'text-[#191522] bg-[#D6F64A]' : 'text-[#4E465F]'
          }`}
        >
          <ListChecks className="w-5 h-5" aria-hidden="true" />
          <span className="font-extrabold text-[11px]">Tasks</span>
        </button>

        <button
          type="button"
          onClick={() => navigateSection('learn')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
            activeSection === 'learn' ? 'text-[#191522] bg-[#75D5FF]' : 'text-[#4E465F]'
          }`}
        >
          <GraduationCap className="w-5 h-5" aria-hidden="true" />
          <span className="font-extrabold text-[11px]">Learn</span>
        </button>

        <button
          type="button"
          onClick={() => navigateSection('partner')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
            activeSection === 'partner' ? 'text-[#191522] bg-[#FF91C8]' : 'text-[#4E465F]'
          }`}
        >
          <Users className="w-5 h-5" aria-hidden="true" />
          <span className="font-extrabold text-[11px]">Partner</span>
        </button>

        <button
          type="button"
          onClick={() => (user ? setProfileModalOpen(true) : requireSignIn())}
          className="min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[#4E465F] hover:text-[#6025E8] cursor-pointer"
        >
          <User className="w-5 h-5" aria-hidden="true" />
          <span className="font-extrabold text-[11px]">{user ? 'Profile' : 'Sign in'}</span>
        </button>
      </nav>

      {/* Ask OUTS11: floating trigger on desktop only; mobile opens from header button */}
      <Guide
        go={guideAction}
        floating
        desktopOnlyFloating
        openExternal={guideOpen}
        onOpenChange={setGuideOpen}
      />

      {/* Modals */}
      <CreateListingModal
        open={createOpen}
        draftText={draftText}
        draftPrefill={guideDraft}
        initialMode={createMode}
        editItem={editingItem}
        onClose={() => {
          setCreateOpen(false);
          setDraftText('');
          setGuideDraft(null);
          setEditingItem(null);
        }}
        onPublished={(item, isDraft) => {
          void refreshMarketplaceData();
          const sandbox =
            item.fundingGateway === 'razorpay_test' ||
            item.fundingGateway === 'payu_test' ||
            item.fundingStatus === 'sandbox_paid';
          showToast(isDraft ? 'Saved as draft ✓' : sandbox ? 'Test checkout verified. Saved privately. No money moved.' : 'Listing saved ✓');
          triggerQuickFeedback(isDraft ? 'Draft saved!' : sandbox ? 'Test checkout verified' : 'Listing saved!', 'listing_publish');
        }}
      />

      <AdsCampaignModal
        open={adsOpen}
        onClose={() => setAdsOpen(false)}
        onSubmitted={() => {
          void refreshMarketplaceData();
          navigateSection('ads');
          setAdsTab('ad_status');
          showToast('Submitted for review. Pay here once approved.');
          triggerQuickFeedback('Ad submitted!', 'ads_submit');
        }}
      />

      <ListingDetailModal
        item={detailItem}
        onClose={() => setDetailItem(null)}
        onEditListing={(it) => {
          setEditingItem(it);
          setCreateOpen(true);
        }}
        onListingUpdated={() => void refreshMarketplaceData()}
        onTransactionCreated={(tx: TransactionRecord) => {
          void refreshMarketplaceData();
          setDetailItem(null);
          setActiveTx(tx);
          triggerQuickFeedback('Order started!', 'transaction_start');
        }}
        onDiscuss={(app) => handleOpenChatForApplication(app, detailItem?.ownerName)}
        onOpenOrderForListing={(listingId) => {
          setDetailItem(null);
          const found = transactions.find((t) => t.listingId === listingId);
          if (found) {
            setActiveTx(found);
          } else {
            navigateSection('payments');
          }
        }}
        onToast={showToast}
      />

      <TransactionWorkspaceModal
        transaction={activeTx}
        onClose={() => setActiveTx(null)}
        onUpdated={(updated) => {
          setActiveTx(updated);
          void refreshMarketplaceData();
          const st: TransactionState = updated.state;
          if (st === 'Completed' || st === 'Work Submitted') {
            triggerQuickFeedback(`Moved to ${st}!`, `tx_${st}`);
          }
        }}
        onOpenChatWith={handleOpenChatForTx}
        onToast={showToast}
      />

      <MessagesModal
        key={(user?.uid || 'guest') + String(messagesOpen) + (activeConversationId || '')}
        open={messagesOpen}
        initialConversationId={activeConversationId}
        onClose={() => {
          setMessagesOpen(false);
          setActiveConversationId(null);
        }}
        onToast={showToast}
      />

      <ProfileVerificationModal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        onToast={showToast}
      />

      <TrustModal
        open={trustModalOpen}
        onClose={() => setTrustModalOpen(false)}
        isSignedIn={Boolean(user)}
        isStudentVerified={isStudentVerified}
        verificationStatus={profile?.studentVerificationStatus}
        onOpenVerify={() => setProfileModalOpen(true)}
      />

      <ContextualFeedbackToast
        visible={quickFeedbackVisible}
        label={quickFeedbackLabel}
        onSmooth={() => {
          setQuickFeedbackDismissed(true);
          setQuickFeedbackVisible(false);
          showToast('Thanks for your feedback!');
        }}
        onReportProblem={() => {
          setQuickFeedbackDismissed(true);
          setQuickFeedbackVisible(false);
          setFeedbackOpen(true);
        }}
        onDismiss={() => {
          setQuickFeedbackDismissed(true);
          setQuickFeedbackVisible(false);
        }}
      />

      {/* Feedback modal only — floating button removed so Ask OUTS11 owns bottom-right */}
      <FeedbackWidget
        openExternal={feedbackOpen}
        onOpenChange={setFeedbackOpen}
        sourceContext={feedbackContext}
        hideFloatingButton
        onSubmitted={(msg) => showToast(msg)}
      />
    </div>
  );
}
