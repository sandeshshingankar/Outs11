'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  CreditCard,
  ExternalLink,
  GraduationCap,
  Home,
  ListChecks,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  Plus,
  PlusCircle,
  ReceiptText,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { BrandLogo } from '@/components/BrandLogo';
import { CampusImage } from '@/components/CampusImage';
import { CreateActionMode, CreateListingModal } from '@/components/CreateListingModal';
import { AdCampaignRecord, AdsCampaignModal } from '@/components/AdsCampaignModal';
import { ListingDetailModal } from '@/components/ListingDetailModal';
import { TransactionWorkspaceModal } from '@/components/TransactionWorkspaceModal';
import { MessagesModal } from '@/components/MessagesModal';
import { ProfileVerificationModal } from '@/components/ProfileVerificationModal';
import {
  ContextualFeedbackToast,
  FeedbackWidget,
} from '@/components/FeedbackWidget';
import { formatInrFromPaise } from '@/lib/commission';
import {
  ApplicationRecord,
  ImageKey,
  ModuleCategory,
  OpportunityItem,
  resolveListingVisual,
  SAMPLE_OPPORTUNITIES,
  TransactionRecord,
} from '@/lib/marketplace-data';
import { TransactionState } from '@/lib/transactions';
import { startRazorpayCheckoutFlow } from '@/lib/razorpay-client';
import { UpiPaymentPanel, UpiPaymentSuccessResult } from '@/components/UpiPaymentPanel';

type FilterTab = 'All' | ModuleCategory;
type WorkspaceTab = 'discover' | 'my_listings' | 'applications' | 'transactions';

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

const CREATE_OPTIONS: {
  mode?: CreateActionMode;
  isAds?: boolean;
  label: string;
  tag: string;
}[] = [
  { mode: 'post_task', label: 'Post Task', tag: 'Tasks' },
  { mode: 'offer_tutoring', label: 'Teach or Learn', tag: 'Learn' },
  { mode: 'list_rent', label: 'List Item', tag: 'Rent' },
  { mode: 'find_partner', label: 'Find Partner', tag: 'Partner' },
  { isAds: true, label: 'Create Ad', tag: 'Ads' },
];

export function DashboardView() {
  const searchParams = useSearchParams();
  const { user, authReady, profile, firstName, isAdmin, isStudentVerified, signInGoogle, logOut } =
    useFirebase();

  const initialModuleParam = searchParams.get('module');
  const initialFilter: FilterTab =
    initialModuleParam === 'Tasks' ||
    initialModuleParam === 'Learn' ||
    initialModuleParam === 'Rent' ||
    initialModuleParam === 'Partner' ||
    initialModuleParam === 'All'
      ? initialModuleParam
      : 'All';
  const initialCreateRent = searchParams.get('create') === 'Rent';
  const initialAds = searchParams.get('ads') === '1';

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeNav, setActiveNav] = useState<string>('Home');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('discover');
  const [currentFilter, setCurrentFilter] = useState<FilterTab>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [nearCampusActive, setNearCampusActive] = useState(false);
  const [locationHint, setLocationHint] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Marketplace & user data
  const [publicListings, setPublicListings] = useState<OpportunityItem[]>([]);
  const [myListings, setMyListings] = useState<OpportunityItem[]>([]);
  const [savedItems, setSavedItems] = useState<SavedEntry[]>([]);
  const [myApplications, setMyApplications] = useState<ApplicationRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [approvedAds, setApprovedAds] = useState<AdCampaignRecord[]>([]);
  const [myAds, setMyAds] = useState<AdCampaignRecord[]>([]);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [loadError, setLoadError] = useState('');

  // Dropdown & Modals
  const [createDropdownOpen, setCreateDropdownOpen] = useState(false);
  const [mobileCreateOpen, setMobileCreateOpen] = useState(false);
  const createMenuRef = useRef<HTMLDivElement | null>(null);

  const [createOpen, setCreateOpen] = useState(initialCreateRent);
  const [createMode, setCreateMode] = useState<CreateActionMode>(
    initialCreateRent ? 'list_rent' : 'post_task'
  );
  const [editingItem, setEditingItem] = useState<OpportunityItem | null>(null);

  const [adsOpen, setAdsOpen] = useState(initialAds);
  const [detailItem, setDetailItem] = useState<OpportunityItem | null>(null);
  const [activeTx, setActiveTx] = useState<TransactionRecord | null>(null);
  const [messagesOpen, setMessagesOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackContext, setFeedbackContext] = useState('dashboard');
  const [quickFeedbackVisible, setQuickFeedbackVisible] = useState(false);
  const [quickFeedbackLabel, setQuickFeedbackLabel] = useState(
    'Done! How did that go?'
  );
  const [quickFeedbackDismissed, setQuickFeedbackDismissed] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [payingAdId, setPayingAdId] = useState<string | null>(null);
  const [activePayAd, setActivePayAd] = useState<AdCampaignRecord | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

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
    upiGatewayConfigured: boolean;
    razorpayConfigured: boolean;
    devMockEnabled: boolean;
    mode: string;
    message?: string;
    setupInstructions?: string[];
  }>({
    configured: false,
    upiGatewayConfigured: false,
    razorpayConfigured: false,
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
          upiGatewayConfigured?: boolean;
          razorpayConfigured?: boolean;
          devMockEnabled?: boolean;
          mode?: string;
          message?: string;
          setupInstructions?: string[];
        }) => {
          if (active) {
            setGatewayMode({
              configured: Boolean(data.configured),
              upiGatewayConfigured: Boolean(data.upiGatewayConfigured),
              razorpayConfigured: Boolean(data.razorpayConfigured),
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
    const handleDocClick = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setCreateDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  const mapListingDoc = useCallback((id: string, data: Record<string, unknown>): OpportunityItem => {
    const cat = (data.category as ModuleCategory) || 'Tasks';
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

  const refreshMarketplaceData = useCallback(async () => {
    if (!authReady) return;
    setLoadError('');

    // 1. Public approved listings (strictly exclude isolated test-mode listings)
    try {
      const q = query(
        collection(db, 'listings'),
        where('isPublic', '==', true),
        where('moderationStatus', '==', 'approved'),
        where('fundingGateway', 'in', ['none', 'upi_gateway', 'razorpay_live']),
        where('fundingStatus', 'in', ['not_required', 'unpaid', 'verified']),
        limit(40)
      );
      const snap = await getDocs(q);
      setPublicListings(
        snap.docs
          .map((d) => mapListingDoc(d.id, d.data()))
          .filter((item) => item.fundingGateway !== 'razorpay_test' && item.fundingStatus !== 'sandbox_paid')
      );
    } catch {
      // Sample listings remain visible
    }

    // 2. Public approved + paid + active Sponsored Ads (strictly exclude isolated test-mode campaigns)
    try {
      const adsQ = query(
        collection(db, 'adCampaigns'),
        where('moderationStatus', '==', 'approved'),
        where('status', '==', 'active'),
        where('paymentStatus', '==', 'verified'),
        where('paymentMode', 'in', ['upi_gateway', 'razorpay_live']),
        limit(12)
      );
      const adsSnap = await getDocs(adsQ);
      setApprovedAds(
        adsSnap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AdCampaignRecord, 'id'>),
          }))
          .filter(
            (ad) =>
              ad.paymentMode !== 'razorpay_test' &&
              ad.paymentMode !== 'upi_gateway_sandbox' &&
              ad.paymentMode !== 'dev_mock' &&
              ad.paymentStatus === 'verified'
          )
      );
    } catch {
      // Ignore empty/permission edge
    }

    if (!user) return;
    const uid = sanitizeId(user.uid);
    let hadError = false;

    try {
      const myQ = query(collection(db, 'listings'), where('ownerId', '==', uid), limit(30));
      const mySnap = await getDocs(myQ);
      setMyListings(mySnap.docs.map((d) => mapListingDoc(d.id, d.data())));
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
      const txQ = query(
        collection(db, 'transactions'),
        where('participantIds', 'array-contains', uid),
        limit(30)
      );
      const txSnap = await getDocs(txQ);
      setTransactions(
        txSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TransactionRecord, 'id'>),
        }))
      );
    } catch {
      hadError = true;
    }

    try {
      const myAdsQ = query(
        collection(db, 'adCampaigns'),
        where('ownerId', '==', uid),
        limit(15)
      );
      const myAdsSnap = await getDocs(myAdsQ);
      setMyAds(
        myAdsSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdCampaignRecord, 'id'>),
        }))
      );
    } catch {
      hadError = true;
    }

    try {
      const actQ = query(
        collection(db, 'activities'),
        where('userId', '==', uid),
        limit(30)
      );
      const actSnap = await getDocs(actQ);
      setActivities(
        actSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            listingId: String(data.listingId || ''),
            title: String(data.title || 'Activity'),
            category: (data.category as ModuleCategory) || 'Tasks',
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
      setLoadError('Something went wrong. Please try again.');
    }
  }, [authReady, user, mapListingDoc]);

  useEffect(() => {
    const t = setTimeout(() => {
      void refreshMarketplaceData();
    }, 0);
    return () => clearTimeout(t);
  }, [refreshMarketplaceData]);

  // Guest fallback for saved bookmarks when not signed in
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

  const allOpportunities = useMemo(() => {
    return [...publicListings, ...SAMPLE_OPPORTUNITIES];
  }, [publicListings]);

  const filteredOpportunities = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return allOpportunities.filter((item) => {
      if (item.status === 'cancelled' || item.status === 'closed') return false;
      const matchCat = currentFilter === 'All' || item.cat === currentFilter;
      const matchCampus =
        !nearCampusActive ||
        item.deliveryMethod === 'On-Campus' ||
        item.deliveryMethod === 'Hybrid' ||
        Boolean(item.campusArea);
      const matchQ =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.cat.toLowerCase().includes(q) ||
        item.subTag.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q);
      return matchCat && matchCampus && matchQ;
    });
  }, [allOpportunities, currentFilter, nearCampusActive, debouncedSearch]);

  const savedIds = useMemo(() => new Set(savedItems.map((s) => s.listingId)), [savedItems]);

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

  const handlePayAd = async (ad: AdCampaignRecord) => {
    if (!user || payingAdId) return;

    setPayingAdId(ad.id);
    try {
      let activeGateway = gatewayMode;
      if (gatewayMode.mode === 'disabled') {
        try {
          const cfgRes = await fetch('/api/payments/config', { cache: 'no-store' });
          if (cfgRes.ok) {
            const cfg = (await cfgRes.json()) as Partial<typeof gatewayMode>;
            activeGateway = {
              configured: Boolean(cfg.configured),
              upiGatewayConfigured: Boolean(cfg.upiGatewayConfigured),
              razorpayConfigured: Boolean(cfg.razorpayConfigured),
              devMockEnabled: Boolean(cfg.devMockEnabled),
              mode: cfg.mode || 'disabled',
              message: cfg.message,
              setupInstructions: Array.isArray(cfg.setupInstructions)
                ? cfg.setupInstructions
                : undefined,
            };
            setGatewayMode(activeGateway);
          }
        } catch {
          // Proceed with loaded config
        }
      }

      if (
        activeGateway.upiGatewayConfigured ||
        activeGateway.devMockEnabled ||
        !activeGateway.razorpayConfigured
      ) {
        setActivePayAd(ad);
        return;
      }

      const outcome = await startRazorpayCheckoutFlow({
        recordId: ad.id,
        purpose: 'ad',
        name: 'OUTS11 Ads',
        description: ad.title,
        prefill: { name: firstName, email: user.email || '' },
        getIdToken: () => user.getIdToken(),
        onAttemptFailed: (msg) => showToast(msg),
      });

      if (outcome.status !== 'verified') {
        showToast(outcome.message);
        return;
      }

      showToast(
        outcome.data.isTestMode
          ? 'Test payment successful ✓ Ad saved in isolated Test Mode.'
          : 'Ad paid and published ✓'
      );
      void refreshMarketplaceData();
    } catch {
      showToast('Something went wrong. Please try again.');
    } finally {
      setPayingAdId(null);
    }
  };

  const handleUpiAdPaid = async (ad: AdCampaignRecord, result: UpiPaymentSuccessResult) => {
    try {
      await updateDoc(doc(db, 'adCampaigns', ad.id), {
        paymentMode: result.fundingGateway,
        paymentStatus: result.fundingStatus,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      setActivePayAd(null);
      showToast(
        result.isSimulation
          ? `Ad activated (${result.fundingGateway === 'upi_gateway_sandbox' ? 'UPI Sandbox' : 'Dev Test'}) ✓`
          : 'Ad paid and published ✓'
      );
      void refreshMarketplaceData();
    } catch {
      showToast('Payment verified, but updating ad status failed. Please refresh.');
    }
  };

  const openCreateWithAction = (opt: { mode?: CreateActionMode; isAds?: boolean }) => {
    setCreateDropdownOpen(false);
    setMobileCreateOpen(false);
    if (opt.isAds) {
      setAdsOpen(true);
      return;
    }
    if (opt.mode) {
      setEditingItem(null);
      setCreateMode(opt.mode);
      setCreateOpen(true);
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
      const existing = snap.docs.find((d) => d.data().transactionId === tx.id);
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

  const handleNavClick = (label: string, targetId: string, filter?: FilterTab, tab?: WorkspaceTab) => {
    setActiveNav(label);
    if (filter) setCurrentFilter(filter);
    if (tab) setWorkspaceTab(tab);
    const el = document.getElementById(targetId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const initials = (firstName || 'ST').slice(0, 2).toUpperCase();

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
          className="w-full h-40 object-cover bg-light-surface"
        />
      );
    }
    return <CampusImage src={visual.src} alt={visual.alt} className="w-full h-40" />;
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface text-light-on-surface">
      {/* Collapsible Desktop Sidebar */}
      <aside
        className={`hidden lg:flex shrink-0 bg-light-surface-container border-r border-light-outline-variant p-4 flex-col justify-between h-screen sticky top-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-60'
        }`}
      >
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between px-1">
            <BrandLogo href="/" size="md" hideText={sidebarCollapsed} />
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="min-w-[36px] min-h-[36px] rounded-full hover:bg-light-surface text-light-on-surface-variant grid place-items-center cursor-pointer"
            >
              {sidebarCollapsed ? (
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => openCreateWithAction({ mode: 'post_task' })}
            className="min-h-[44px] w-full py-2.5 px-4 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm shadow-sm hover:bg-brand-purple-deep transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!sidebarCollapsed && <span>+ Create</span>}
          </button>

          <nav className="flex flex-col gap-1" aria-label="Navigation">
            {[
              { label: 'Home', icon: Home, target: 'top', filter: undefined, tab: 'discover' as WorkspaceTab },
              { label: 'Tasks', icon: ListChecks, target: 'recommended', filter: 'Tasks' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'Learn', icon: GraduationCap, target: 'recommended', filter: 'Learn' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'Rent', icon: Camera, target: 'recommended', filter: 'Rent' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'Partner', icon: Users, target: 'recommended', filter: 'Partner' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'My Posts', icon: Briefcase, target: 'workspace-hub', filter: undefined, tab: 'my_listings' as WorkspaceTab },
              { label: 'Orders', icon: ReceiptText, target: 'workspace-hub', filter: undefined, tab: 'transactions' as WorkspaceTab },
            ].map((nav) => {
              const Icon = nav.icon;
              const isActive = activeNav === nav.label;
              return (
                <button
                  key={nav.label}
                  type="button"
                  onClick={() => handleNavClick(nav.label, nav.target, nav.filter, nav.tab)}
                  className={`min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl font-bold text-sm transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-brand-lavender text-on-brand-lavender'
                      : 'text-light-on-surface-variant hover:bg-light-surface'
                  } ${sidebarCollapsed ? 'justify-center' : ''}`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span>{nav.label}</span>}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMessagesOpen(true)}
              className={`min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl font-bold text-sm text-light-on-surface-variant hover:bg-light-surface transition-colors cursor-pointer whitespace-nowrap ${
                sidebarCollapsed ? 'justify-center' : ''
              }`}
            >
              <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>Messages</span>}
            </button>

            {isAdmin && (
              <Link
                href="/admin"
                className={`min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl font-bold text-sm bg-brand-midnight text-on-brand-midnight hover:bg-brand-purple transition-colors whitespace-nowrap ${
                  sidebarCollapsed ? 'justify-center' : ''
                }`}
              >
                <Shield className="w-4 h-4 shrink-0 text-brand-orange" aria-hidden="true" />
                {!sidebarCollapsed && <span>Admin</span>}
              </Link>
            )}
          </nav>
        </div>

        <div className="pt-3 border-t border-light-outline-variant flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => (user ? setProfileModalOpen(true) : signInGoogle().catch(() => {}))}
            className="min-h-[44px] flex items-center gap-3 min-w-0 text-left cursor-pointer"
          >
            <span className="w-9 h-9 rounded-full bg-brand-midnight text-on-brand-midnight grid place-items-center font-bold text-xs shrink-0">
              {initials}
            </span>
            {!sidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-bold truncate">
                  {user ? firstName : 'Guest'}
                </span>
                <span className="text-xs font-bold text-brand-purple truncate">
                  {user ? (isStudentVerified ? 'Verified ID' : 'Verify ID →') : 'Sign in →'}
                </span>
              </div>
            )}
          </button>
          {!sidebarCollapsed && user && (
            <button
              type="button"
              onClick={() => logOut()}
              aria-label="Log out"
              className="min-w-[36px] min-h-[36px] rounded-full text-light-on-surface-variant hover:text-error hover:bg-light-surface grid place-items-center cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Desktop Persistent Top Header */}
        <header className="hidden lg:flex sticky top-0 z-30 bg-light-surface-container/95 backdrop-blur-xs border-b border-light-outline-variant px-8 h-16 items-center justify-between gap-4">
          <span className="font-headline text-sm font-bold text-light-on-surface-variant">
            {currentFilter === 'All' ? 'Explore Campus' : currentFilter}
          </span>

          <div className="flex items-center gap-2.5">
            <div className="relative" ref={createMenuRef}>
              <button
                type="button"
                onClick={() => setCreateDropdownOpen((o) => !o)}
                className="min-h-[44px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs hover:bg-brand-purple-deep transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>+ Create</span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {createDropdownOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-2xl bg-light-surface-container border border-light-outline shadow-xl p-1.5 z-50 flex flex-col gap-0.5">
                  {CREATE_OPTIONS.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => openCreateWithAction(opt)}
                      className="min-h-[40px] px-3 py-2 rounded-xl hover:bg-brand-lavender/50 text-left flex items-center justify-between text-xs font-bold cursor-pointer"
                    >
                      <span>{opt.label}</span>
                      <span className="text-[11px] text-brand-purple">{opt.tag}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMessagesOpen(true)}
              className="min-h-[44px] px-4 py-2 rounded-full bg-light-surface border border-light-outline text-xs font-bold inline-flex items-center gap-1.5 hover:border-brand-purple cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-brand-purple" aria-hidden="true" />
              <span>Messages</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                className="min-h-[44px] px-4 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isStudentVerified ? 'Verified' : 'Verify ID'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className="min-h-[44px] px-4 py-2 rounded-full border border-light-outline text-light-on-surface text-xs font-bold inline-flex items-center hover:border-brand-purple transition-colors whitespace-nowrap"
                >
                  Log In
                </Link>
                <Link
                  href="/register"
                  className="min-h-[44px] px-4 py-2 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold inline-flex items-center hover:bg-brand-purple-deep transition-colors whitespace-nowrap"
                >
                  Sign Up
                </Link>
              </div>
            )}
          </div>
        </header>

        {/* Mobile Sticky Header */}
        <header className="lg:hidden sticky top-0 z-40 bg-light-surface-container/95 backdrop-blur-xs border-b border-light-outline-variant px-2.5 sm:px-4 h-16 flex items-center justify-between gap-1.5">
          <BrandLogo href="/" size="sm" />
          <div className="flex items-center gap-1.5 shrink-0">
            {isAdmin && (
              <Link
                href="/admin"
                className="min-h-[36px] px-2.5 py-1.5 rounded-full bg-brand-orange text-on-brand-orange font-bold text-[11px] inline-flex items-center whitespace-nowrap"
              >
                Admin
              </Link>
            )}
            {!user ? (
              <>
                <Link
                  href="/login"
                  className="min-h-[36px] px-2.5 py-1.5 rounded-full border border-light-outline text-light-on-surface font-bold text-[11px] inline-flex items-center whitespace-nowrap"
                >
                  Log In
                </Link>
                <Link
                  href="/register"
                  className="min-h-[36px] px-2.5 py-1.5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-[11px] inline-flex items-center whitespace-nowrap"
                >
                  Sign Up
                </Link>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                className="min-h-[36px] px-3 py-1.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-[11px] cursor-pointer whitespace-nowrap"
              >
                {isStudentVerified ? 'Verified' : 'Verify ID'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="min-h-[36px] px-3 py-1.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs cursor-pointer"
            >
              Feedback
            </button>
          </div>
        </header>

        {/* Main Workspace Body */}
        <main id="top" className="flex-1 p-4 lg:p-8 pb-28 max-w-[1160px] flex flex-col gap-6">
          {/* 1. Simple Greeting + Search Bar */}
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl lg:text-3xl font-extrabold text-light-on-surface">
                  Hey, {firstName}!
                </h1>
                {user && !isStudentVerified && (
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(true)}
                    className="text-xs font-bold text-brand-purple hover:underline cursor-pointer mt-0.5"
                  >
                    Verify your Student ID →
                  </button>
                )}
              </div>
              <Link
                href="/onboarding"
                className="min-h-[40px] px-4 py-2 rounded-full bg-light-surface-container border border-light-outline text-xs font-bold text-light-on-surface hover:border-brand-purple inline-flex items-center"
              >
                Update Goals
              </Link>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex-1 flex items-center gap-3 px-4 rounded-2xl bg-light-surface-container border border-light-outline focus-within:border-brand-purple min-h-[48px]">
                <Search className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tasks, tutors, rentals, or partners..."
                  className="bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-sm font-medium w-full"
                />
              </div>
              <button
                type="button"
                onClick={handleToggleNearbyCampus}
                className={`min-h-[48px] px-4 rounded-2xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  nearCampusActive
                    ? 'bg-brand-midnight text-on-brand-midnight border-brand-midnight'
                    : 'bg-light-surface-container border-light-outline text-light-on-surface hover:border-brand-purple'
                }`}
              >
                <MapPin className="w-4 h-4" aria-hidden="true" />
                <span>{locationHint || 'Near campus'}</span>
              </button>
            </div>
          </section>

          {loadError && (
            <div className="p-3.5 rounded-2xl bg-error-soft text-on-error-soft text-xs font-bold flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{loadError}</span>
              </span>
              <button
                type="button"
                onClick={() => void refreshMarketplaceData()}
                className="min-h-[36px] px-3.5 rounded-full bg-light-surface text-light-on-surface font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* 2. Five Module Shortcuts + Direct Create CTAs */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="rounded-3xl bg-brand-purple text-on-brand-purple p-4 flex flex-col justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab('discover');
                  setCurrentFilter('Tasks');
                }}
                className="text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="font-headline text-base font-bold">Tasks</span>
                <ListChecks className="w-5 h-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => openCreateWithAction({ mode: 'post_task' })}
                className="min-h-[40px] px-3 py-1.5 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold w-fit cursor-pointer"
              >
                Post Task
              </button>
            </div>

            <div className="rounded-3xl bg-brand-orange text-on-brand-orange p-4 flex flex-col justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab('discover');
                  setCurrentFilter('Learn');
                }}
                className="text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="font-headline text-base font-bold">Learn</span>
                <GraduationCap className="w-5 h-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => openCreateWithAction({ mode: 'offer_tutoring' })}
                className="min-h-[40px] px-3 py-1.5 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold w-fit cursor-pointer"
              >
                Teach or Learn
              </button>
            </div>

            <div className="rounded-3xl bg-brand-lavender text-on-brand-lavender border border-light-outline p-4 flex flex-col justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab('discover');
                  setCurrentFilter('Rent');
                }}
                className="text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="font-headline text-base font-bold">Rent</span>
                <Camera className="w-5 h-5 text-brand-purple" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => openCreateWithAction({ mode: 'list_rent' })}
                className="min-h-[40px] px-3 py-1.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold w-fit cursor-pointer"
              >
                List Item
              </button>
            </div>

            <div className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline p-4 flex flex-col justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceTab('discover');
                  setCurrentFilter('Partner');
                }}
                className="text-left flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="font-headline text-base font-bold">Partner</span>
                <Users className="w-5 h-5 text-brand-purple" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => openCreateWithAction({ mode: 'find_partner' })}
                className="min-h-[40px] px-3 py-1.5 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold w-fit cursor-pointer"
              >
                Find Partner
              </button>
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-3xl bg-brand-midnight text-on-brand-midnight p-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-headline text-base font-bold">Ads</span>
                <Megaphone className="w-5 h-5 text-brand-orange" aria-hidden="true" />
              </div>
              <button
                type="button"
                onClick={() => setAdsOpen(true)}
                className="min-h-[40px] px-3 py-1.5 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold w-fit cursor-pointer"
              >
                Create Ad
              </button>
            </div>
          </section>

          {/* 3. Workspace Tabs */}
          <section id="workspace-hub" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'discover', label: 'Explore' },
                  { id: 'my_listings', label: `My Posts (${myListings.length + myAds.length})` },
                  { id: 'applications', label: `Applications (${myApplications.length})` },
                  { id: 'transactions', label: `Orders (${transactions.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWorkspaceTab(t.id)}
                  className={`min-h-[40px] px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    workspaceTab === t.id
                      ? 'bg-brand-purple text-on-brand-purple'
                      : 'bg-light-surface-container border border-light-outline text-light-on-surface hover:border-brand-purple'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {workspaceTab === 'discover' && currentFilter !== 'All' && (
              <button
                type="button"
                onClick={() => setCurrentFilter('All')}
                className="min-h-[36px] px-3.5 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Showing: {currentFilter}</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </section>

          {/* MY POSTS & ADS */}
          {workspaceTab === 'my_listings' && (
            <section className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-xl font-bold">My Posts &amp; Ads</h2>
                <button
                  type="button"
                  onClick={() => openCreateWithAction({ mode: 'post_task' })}
                  className="min-h-[40px] px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                >
                  + New Post
                </button>
              </div>

              {myListings.length === 0 && myAds.length === 0 ? (
                <div className="rounded-3xl bg-light-surface-container border border-light-outline p-6 text-center text-sm text-light-on-surface-variant">
                  No posts yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {myListings.map((item) => {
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
                        className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col justify-between gap-3 cursor-pointer hover:border-brand-purple"
                      >
                        <div>
                          <div className="flex items-center justify-between text-xs font-bold gap-2">
                            <span
                              className={`uppercase ${
                                item.status === 'cancelled'
                                  ? 'text-error'
                                  : 'text-brand-purple'
                              }`}
                            >
                              {item.cat} ·{' '}
                              {item.status === 'awaiting_payment'
                                ? 'Unpaid'
                                : item.status === 'cancelled'
                                  ? 'Cancelled'
                                  : item.status}
                            </span>
                            <span className="font-mono shrink-0">{item.price}</span>
                          </div>
                          <h3 className="text-base font-bold mt-1">{item.title}</h3>
                          {item.fundingGateway === 'razorpay_test' && (
                            <p className="text-[10px] font-extrabold uppercase text-amber-900 bg-amber-100 border border-amber-300 rounded px-2 py-0.5 w-fit mt-1">
                              TEST MODE (Isolated)
                            </p>
                          )}
                          {refundBadge && (
                            <p className="text-[11px] font-bold text-brand-purple mt-1">
                              {refundBadge}
                            </p>
                          )}
                        </div>
                        <span className="text-xs font-bold text-brand-purple">
                          {item.status === 'awaiting_payment'
                            ? 'Pay & Publish →'
                            : item.status === 'cancelled'
                              ? 'View Status →'
                              : 'Manage →'}
                        </span>
                      </article>
                    );
                  })}

                  {myAds.map((ad) => {
                    const isPaid =
                      ad.paymentStatus === 'verified' ||
                      ad.paymentStatus === 'dev_mock_paid' ||
                      ad.paymentStatus === 'sandbox_paid';
                    const canPay = ad.moderationStatus === 'approved' && !isPaid;

                    return (
                      <div
                        key={ad.id}
                        className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="text-brand-orange uppercase">
                              Ad ·{' '}
                              {ad.moderationStatus === 'pending'
                                ? 'In review'
                                : ad.moderationStatus === 'rejected'
                                  ? 'Rejected'
                                  : isPaid
                                    ? ad.paymentMode === 'razorpay_test'
                                      ? 'Test Mode (Isolated)'
                                      : 'Live'
                                    : 'Approved'}
                            </span>
                            <span className="font-mono">{formatInrFromPaise(ad.totalPaise)}</span>
                          </div>
                          <h3 className="text-base font-bold mt-1">{ad.title}</h3>
                          <p className="text-xs text-light-on-surface-variant mt-0.5">
                            {ad.days} day{ad.days === 1 ? '' : 's'}
                          </p>
                        </div>
                        {canPay && (
                          <button
                            type="button"
                            disabled={payingAdId === ad.id}
                            onClick={() => void handlePayAd(ad)}
                            className="min-h-[40px] px-4 py-2 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold inline-flex items-center justify-center gap-1.5 w-fit cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {payingAdId === ad.id
                                ? 'Processing...'
                                : gatewayMode.razorpayConfigured
                                  ? `Pay ${formatInrFromPaise(ad.totalPaise)}${
                                      gatewayMode.mode === 'razorpay_test' ? ' (Test Mode)' : ''
                                    }`
                                  : `Pay via UPI ${formatInrFromPaise(ad.totalPaise)}${
                                      !gatewayMode.upiGatewayConfigured &&
                                      !gatewayMode.razorpayConfigured &&
                                      gatewayMode.devMockEnabled
                                        ? ' (Dev Test)'
                                        : gatewayMode.mode === 'upi_gateway_sandbox'
                                          ? ' (Sandbox)'
                                          : ''
                                    }`}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* MY APPLICATIONS */}
          {workspaceTab === 'applications' && (
            <section className="flex flex-col gap-4">
              <h2 className="font-headline text-xl font-bold">Applications</h2>
              {myApplications.length === 0 ? (
                <div className="rounded-3xl bg-light-surface-container border border-light-outline p-6 text-center text-sm text-light-on-surface-variant">
                  No applications yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {myApplications.map((app) => (
                    <div
                      key={app.id}
                      className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-brand-purple uppercase">
                          {app.category} · {app.status}
                        </span>
                        <span className="font-mono">
                          {formatInrFromPaise(app.proposedAmountPaise)}
                        </span>
                      </div>
                      <h3 className="text-base font-bold">{app.listingTitle}</h3>
                      <p className="text-xs text-light-on-surface-variant">{app.proposal}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* MY TRANSACTIONS */}
          {workspaceTab === 'transactions' && (
            <section className="flex flex-col gap-4">
              <h2 className="font-headline text-xl font-bold">Orders</h2>
              {transactions.length === 0 ? (
                <div className="rounded-3xl bg-light-surface-container border border-light-outline p-6 text-center text-sm text-light-on-surface-variant">
                  No active orders yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {transactions.map((tx) => (
                    <div
                      key={tx.id}
                      onClick={() => setActiveTx(tx)}
                      className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2 cursor-pointer hover:border-brand-purple"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold">
                          {tx.state}
                        </span>
                        <span className="font-mono text-xs font-bold">
                          {formatInrFromPaise(tx.customerTotalPaise)}
                        </span>
                      </div>
                      <h3 className="text-base font-bold">{tx.title}</h3>
                      {tx.paymentGateway === 'razorpay_test' && (
                        <span className="text-[10px] font-extrabold uppercase text-amber-900 bg-amber-100 border border-amber-300 rounded px-2 py-0.5 w-fit">
                          TEST MODE · {tx.paymentStatus}
                        </span>
                      )}
                      <span className="text-xs font-bold text-brand-purple">Open →</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 4. RECOMMENDED CARDS (Clean Visual Feed) */}
          {workspaceTab === 'discover' && (
            <>
              <section id="recommended" className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-xl font-bold text-light-on-surface">
                    Recommended
                  </h2>
                  <span className="font-bold text-xs text-brand-purple tabular-nums">
                    {filteredOpportunities.length}
                  </span>
                </div>

                {filteredOpportunities.length === 0 ? (
                  <div className="rounded-3xl bg-light-surface-container border border-light-outline p-8 text-center flex flex-col items-center gap-3">
                    <p className="text-sm font-bold text-light-on-surface">
                      No matching listings found.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentFilter('All');
                        setSearchQuery('');
                        setNearCampusActive(false);
                        setLocationHint('');
                      }}
                      className="min-h-[44px] px-5 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs cursor-pointer"
                    >
                      Show All
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {filteredOpportunities.map((item) => {
                      const isSaved = savedIds.has(sanitizeId(item.id));
                      return (
                        <article
                          key={item.id}
                          onClick={() => setDetailItem(item)}
                          className="group rounded-3xl bg-light-surface-container border border-light-outline shadow-sm hover:-translate-y-0.5 hover:shadow-md transition-all overflow-hidden flex flex-col justify-between cursor-pointer"
                        >
                          <div className="relative">
                            {renderCardCover(item)}
                            <button
                              type="button"
                              onClick={(e) => void handleToggleSave(item, e)}
                              aria-label={`Save ${item.title}`}
                              className="absolute top-3 right-3 w-11 h-11 rounded-full bg-light-surface-container/95 text-light-on-surface shadow-sm grid place-items-center hover:text-brand-purple cursor-pointer"
                            >
                              <Bookmark
                                className={`w-4 h-4 ${
                                  isSaved ? 'fill-brand-purple text-brand-purple' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          <div className="p-4 flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-brand-purple uppercase">
                                {item.cat}
                              </span>
                              <span className="font-mono text-sm font-extrabold tabular-nums text-light-on-surface">
                                {item.price}
                              </span>
                            </div>

                            <h3 className="text-base font-bold text-light-on-surface line-clamp-1">
                              {item.title}
                            </h3>

                            <p className="text-xs font-medium text-light-on-surface-variant line-clamp-1">
                              {item.avail}
                            </p>

                            <span className="pt-1 font-bold text-xs text-brand-purple inline-flex items-center gap-1">
                              <span>{item.cta}</span>
                              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 5. Approved & Paid Live Sponsored Ads */}
              {approvedAds.length > 0 && (
                <section className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-headline text-lg font-bold">Sponsored</h2>
                    <button
                      type="button"
                      onClick={() => setAdsOpen(true)}
                      className="text-xs font-bold text-brand-orange hover:underline cursor-pointer"
                    >
                      Advertise →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {approvedAds.map((ad) => {
                      const creative = ad.mediaAttachments?.[0];
                      const cardContent = (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold truncate">{ad.title}</span>
                            <span className="px-2 py-0.5 rounded bg-brand-orange/20 border border-brand-orange font-bold text-[10px] shrink-0">
                              Sponsored
                            </span>
                          </div>
                          {creative?.url &&
                            (creative.kind === 'video' ? (
                              <video
                                src={creative.url}
                                controls
                                muted
                                playsInline
                                className="w-full max-h-48 rounded-2xl object-cover bg-brand-midnight"
                              />
                            ) : (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={creative.url}
                                alt={ad.title}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-44 rounded-2xl object-cover bg-light-surface"
                              />
                            ))}
                          <p className="text-xs text-light-on-surface-variant">{ad.offerText}</p>
                          {ad.destinationUrl && (
                            <span className="text-xs font-bold text-brand-purple inline-flex items-center gap-1">
                              <span>Learn more</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </span>
                          )}
                        </>
                      );

                      return ad.destinationUrl ? (
                        <a
                          key={ad.id}
                          href={ad.destinationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2.5 hover:border-brand-orange transition-colors"
                        >
                          {cardContent}
                        </a>
                      ) : (
                        <div
                          key={ad.id}
                          className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2.5"
                        >
                          {cardContent}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}

          {/* 6. My Activities Summary */}
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Saved</h2>
                <span className="text-xs font-bold text-brand-purple">{savedItems.length}</span>
              </div>
              {savedItems.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant">
                  Bookmark items to find them here.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {savedItems.slice(0, 3).map((saved) => (
                    <div
                      key={saved.listingId}
                      className="p-2.5 rounded-xl bg-light-surface flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-bold truncate">{saved.title}</span>
                      <span className="font-mono text-brand-purple shrink-0">
                        {saved.priceLabel}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Active Orders</h2>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab('transactions')}
                  className="text-xs font-bold text-brand-purple hover:underline cursor-pointer"
                >
                  All →
                </button>
              </div>
              {transactions.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant">No active orders.</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {transactions.slice(0, 3).map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setActiveTx(tx)}
                      className="p-2.5 rounded-xl bg-light-surface text-left hover:border-brand-purple border border-transparent flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <span className="font-bold truncate">{tx.title}</span>
                      <span className="text-brand-purple font-bold shrink-0">{tx.state}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Activity History</h2>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab('my_listings')}
                  className="text-xs font-bold text-brand-purple hover:underline cursor-pointer"
                >
                  My Posts →
                </button>
              </div>
              {activities.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant">
                  Published, cancelled, and refund updates appear here.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {activities.slice(0, 3).map((act) => (
                    <div
                      key={act.id}
                      className="p-2.5 rounded-xl bg-light-surface flex flex-col gap-0.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold truncate">{act.title}</span>
                        <span
                          className={`font-bold shrink-0 uppercase text-[10px] ${
                            act.status === 'cancelled' ? 'text-error' : 'text-brand-purple'
                          }`}
                        >
                          {act.status}
                        </span>
                      </div>
                      {act.note && (
                        <span className="text-[11px] text-light-on-surface-variant line-clamp-1">
                          {act.note}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Messages</h2>
                <button
                  type="button"
                  onClick={() => setMessagesOpen(true)}
                  className="text-xs font-bold text-brand-purple hover:underline cursor-pointer"
                >
                  Open Inbox →
                </button>
              </div>
              <p className="text-xs text-light-on-surface-variant">
                Chat 1:1 with performers, tutors, or partners.
              </p>
              <button
                type="button"
                onClick={() => setMessagesOpen(true)}
                className="min-h-[40px] px-4 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold w-fit cursor-pointer"
              >
                Open Messages
              </button>
            </div>
          </section>
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-50 bg-light-surface-container border-t border-light-outline h-16 px-2 grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={() => handleNavClick('Home', 'top', undefined, 'discover')}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-brand-purple cursor-pointer"
        >
          <Home className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Home</span>
        </button>
        <button
          type="button"
          onClick={() => handleNavClick('Explore', 'recommended', 'All', 'discover')}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-light-on-surface-variant cursor-pointer"
        >
          <Compass className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Explore</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileCreateOpen(true)}
          aria-label="Create"
          className="flex flex-col items-center justify-center cursor-pointer"
        >
          <span className="w-11 h-11 rounded-full bg-brand-purple text-on-brand-purple shadow-md grid place-items-center">
            <Plus className="w-6 h-6" aria-hidden="true" />
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMessagesOpen(true)}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-light-on-surface-variant cursor-pointer"
        >
          <MessageSquare className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Messages</span>
        </button>
        <button
          type="button"
          onClick={() => (user ? setProfileModalOpen(true) : signInGoogle().catch(() => {}))}
          className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-light-on-surface-variant cursor-pointer"
        >
          <User className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Profile</span>
        </button>
      </nav>

      {/* Mobile + Create Sheet */}
      {mobileCreateOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-end justify-center p-4"
          onClick={() => setMobileCreateOpen(false)}
        >
          <div
            className="w-full rounded-3xl bg-light-surface-container border border-light-outline p-5 flex flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-headline text-lg font-bold">Create</h3>
              <button
                type="button"
                onClick={() => setMobileCreateOpen(false)}
                className="min-w-[44px] min-h-[44px] rounded-full hover:bg-light-surface grid place-items-center"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            {CREATE_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => openCreateWithAction(opt)}
                className="min-h-[48px] p-3.5 rounded-2xl bg-light-surface border border-light-outline flex items-center justify-between text-xs font-bold cursor-pointer"
              >
                <span>{opt.label}</span>
                <span className="text-brand-purple">{opt.tag}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Modals */}
      <CreateListingModal
        open={createOpen}
        initialMode={createMode}
        editItem={editingItem}
        onClose={() => {
          setCreateOpen(false);
          setEditingItem(null);
        }}
        onPublished={(item, isDraft) => {
          void refreshMarketplaceData();
          showToast(isDraft ? 'Saved as draft ✓' : `${item.title} published ✓`);
          triggerQuickFeedback(isDraft ? 'Draft saved!' : 'Posted!', 'listing_publish');
        }}
      />

      <AdsCampaignModal
        open={adsOpen}
        onClose={() => setAdsOpen(false)}
        onSubmitted={() => {
          void refreshMarketplaceData();
          showToast('Ad submitted for review ✓');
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
        onOpenOrderForListing={(listingId) => {
          setDetailItem(null);
          const found = transactions.find((t) => t.listingId === listingId);
          if (found) {
            setActiveTx(found);
          } else {
            setWorkspaceTab('transactions');
          }
        }}
        onToast={showToast}
      />

      {activePayAd && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Pay for Sponsored Ad via UPI"
          onClick={() => setActivePayAd(null)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-light-surface-container border border-light-outline shadow-2xl p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-lg font-bold">Activate Sponsored Ad</h2>
                <p className="text-xs text-light-on-surface-variant">{activePayAd.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setActivePayAd(null)}
                aria-label="Close"
                className="min-w-[40px] min-h-[40px] rounded-full hover:bg-light-surface grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <UpiPaymentPanel
              purpose="ad"
              recordId={activePayAd.id}
              title={`Sponsored Ad: ${activePayAd.title}`}
              amountPaise={activePayAd.totalPaise}
              setupInstructions={gatewayMode.setupInstructions}
              onPaid={(res) => void handleUpiAdPaid(activePayAd, res)}
            />
          </div>
        </div>
      )}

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
        open={messagesOpen}
        initialConversationId={activeConversationId}
        onClose={() => setMessagesOpen(false)}
        onToast={showToast}
      />

      <ProfileVerificationModal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        onToast={showToast}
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

      {toastMsg && (
        <div className="fixed bottom-20 right-6 z-50 px-4 py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight shadow-lg font-bold text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-brand-orange shrink-0" aria-hidden="true" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="hidden lg:block">
        <FeedbackWidget
          openExternal={feedbackOpen}
          onOpenChange={setFeedbackOpen}
          sourceContext={feedbackContext}
          onSubmitted={(msg) => showToast(msg)}
        />
      </div>
      <div className="lg:hidden">
        <FeedbackWidget
          openExternal={feedbackOpen}
          onOpenChange={setFeedbackOpen}
          sourceContext={feedbackContext}
          hideFloatingButton
          onSubmitted={(msg) => showToast(msg)}
        />
      </div>
    </div>
  );
}
