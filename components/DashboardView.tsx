'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Briefcase,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  FileCheck2,
  GraduationCap,
  Home,
  ListChecks,
  LogOut,
  Megaphone,
  MessageSquare,
  Plus,
  PlusCircle,
  ReceiptText,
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
  IMAGE_BY_KEY,
  ImageKey,
  ModuleCategory,
  OpportunityItem,
  SAMPLE_OPPORTUNITIES,
  TransactionRecord,
} from '@/lib/marketplace-data';
import { TransactionState } from '@/lib/transactions';

type FilterTab = 'All' | ModuleCategory;
type WorkspaceTab = 'discover' | 'my_listings' | 'applications' | 'transactions';

interface SavedEntry {
  listingId: string;
  title: string;
  category: ModuleCategory;
  priceLabel: string;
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
  { mode: 'post_task', label: 'Post a Task', tag: 'Tasks' },
  { mode: 'offer_tutoring', label: 'Offer Peer Tutoring', tag: 'Learn' },
  { mode: 'request_learn', label: 'Request a Learning Session', tag: 'Learn' },
  { mode: 'list_rent', label: 'List an Item for Rent', tag: 'Rent' },
  { mode: 'request_rent', label: 'Request a Rental Item', tag: 'Rent' },
  { mode: 'find_partner', label: 'Find a Partner', tag: 'Partner' },
  { isAds: true, label: 'Create an Advertisement', tag: 'OUTS11 Ads' },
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

  // Marketplace & user data
  const [publicListings, setPublicListings] = useState<OpportunityItem[]>([]);
  const [myListings, setMyListings] = useState<OpportunityItem[]>([]);
  const [savedItems, setSavedItems] = useState<SavedEntry[]>([]);
  const [myApplications, setMyApplications] = useState<ApplicationRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [approvedAds, setApprovedAds] = useState<AdCampaignRecord[]>([]);
  const [myAds, setMyAds] = useState<AdCampaignRecord[]>([]);

  // Dismissible nudges
  const [showTeachNudge, setShowTeachNudge] = useState(true);
  const [showRentNudge, setShowRentNudge] = useState(true);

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
    'Action completed! How was your experience?'
  );
  const [quickFeedbackDismissed, setQuickFeedbackDismissed] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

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
    devMockEnabled: boolean;
    mode: string;
  }>({ configured: false, devMockEnabled: false, mode: 'disabled' });

  // Fetch public gateway availability (never exposes secrets)
  useEffect(() => {
    let active = true;
    fetch('/api/payments/razorpay/order')
      .then((r) => r.json())
      .then((data: { configured?: boolean; devMockEnabled?: boolean; mode?: string }) => {
        if (active) {
          setGatewayMode({
            configured: Boolean(data.configured),
            devMockEnabled: Boolean(data.devMockEnabled),
            mode: data.mode || 'disabled',
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Close topbar + Create dropdown when clicking outside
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
    const isDraft = data.status === 'draft';
    return {
      id,
      ownerId: String(data.ownerId || ''),
      ownerName: String(data.ownerName || 'Student'),
      cat,
      listingMode: (data.listingMode as 'offer' | 'request') || 'request',
      badgeLabel: isDraft ? `Draft • ${cat}` : `Campus • ${cat}`,
      subTag: String(data.subTag || cat),
      title: String(data.title || 'Campus Listing'),
      description: String(data.description || ''),
      requiredSkills: Array.isArray(data.requiredSkills) ? (data.requiredSkills as string[]) : [],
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
      avail: String(data.availability || 'Open'),
      subtitle: `${String(data.availability || 'Open')} • Payout ${String(data.netLabel || data.priceLabel || '₹0')}`,
      cta: String(data.ctaLabel || 'View Details'),
      imageKey: (data.imageKey as ImageKey) || 'coding',
      attachments: Array.isArray(data.attachments) ? data.attachments : [],
      coverFileId: data.coverFileId ? String(data.coverFileId) : undefined,
      isPublic: Boolean(data.isPublic),
      isPaused: Boolean(data.isPaused),
      status: (data.status as OpportunityItem['status']) || 'open',
      isSample: false,
    };
  }, []);

  const refreshMarketplaceData = useCallback(async () => {
    if (!authReady) return;

    // 1. Public approved listings (matching firestore.rules exactly)
    try {
      const q = query(
        collection(db, 'listings'),
        where('isPublic', '==', true),
        where('moderationStatus', '==', 'approved'),
        limit(40)
      );
      const snap = await getDocs(q);
      setPublicListings(snap.docs.map((d) => mapListingDoc(d.id, d.data())));
    } catch {
      // Sample listings remain visible
    }

    // 2. Public approved active Sponsored Ads (matching firestore.rules exactly)
    try {
      const adsQ = query(
        collection(db, 'adCampaigns'),
        where('moderationStatus', '==', 'approved'),
        where('status', '==', 'active'),
        limit(12)
      );
      const adsSnap = await getDocs(adsQ);
      setApprovedAds(
        adsSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AdCampaignRecord, 'id'>),
        }))
      );
    } catch {
      // ignore if empty
    }

    if (!user) return;
    const uid = sanitizeId(user.uid);

    // 3. My Listings & Drafts
    try {
      const myQ = query(collection(db, 'listings'), where('ownerId', '==', uid), limit(30));
      const mySnap = await getDocs(myQ);
      setMyListings(mySnap.docs.map((d) => mapListingDoc(d.id, d.data())));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'listings');
    }

    // 4. Saved items (includes where userId == uid per firestore.rules)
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
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `users/${uid}/saved`);
    }

    // 5. My Applications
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
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'applications');
    }

    // 6. My Transactions (both as customer and as provider)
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
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'transactions');
    }

    // 7. My Ad Campaigns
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
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'adCampaigns');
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

  const allOpportunities = useMemo(() => {
    return [...publicListings, ...SAMPLE_OPPORTUNITIES];
  }, [publicListings]);

  const filteredOpportunities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allOpportunities.filter((item) => {
      const matchCat = currentFilter === 'All' || item.cat === currentFilter;
      const matchQ =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.cat.toLowerCase().includes(q) ||
        item.subTag.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [allOpportunities, currentFilter, searchQuery]);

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
          showToast('Saved to your list ✓');
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/saved/${safeListingId}`);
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
    showToast(alreadySaved ? 'Removed from Saved' : 'Saved to your list ✓');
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
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'conversations');
      showToast('Could not open 1:1 conversation.');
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
    const coverAtt =
      item.attachments?.find((a) => a.fileId === item.coverFileId && a.kind === 'image') ||
      item.attachments?.find((a) => a.kind === 'image');
    if (coverAtt?.url) {
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={coverAtt.url}
          alt={item.title}
          referrerPolicy="no-referrer"
          className="w-full h-40 object-cover bg-light-surface"
        />
      );
    }
    const imgMeta = IMAGE_BY_KEY[item.imageKey] || IMAGE_BY_KEY.coding;
    return <CampusImage src={imgMeta.src} alt={imgMeta.alt} className="w-full h-40" />;
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface text-light-on-surface">
      {/* Collapsible Desktop Sidebar */}
      <aside
        className={`hidden lg:flex shrink-0 bg-light-surface-container border-r border-light-outline-variant p-4 flex-col justify-between h-screen sticky top-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="flex flex-col gap-5">
          <div className="flex items-center justify-between px-1">
            <BrandLogo href="/" size="md" hideText={sidebarCollapsed} />
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-1.5 rounded-full hover:bg-light-surface text-light-on-surface-variant cursor-pointer"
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
            className="w-full py-3 px-4 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm shadow-sm hover:bg-brand-purple-deep hover:-translate-y-0.5 transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!sidebarCollapsed && <span>+ Create</span>}
          </button>

          <nav className="flex flex-col gap-1" aria-label="Workspace navigation">
            {[
              { label: 'Home', icon: Home, target: 'top', filter: undefined, tab: 'discover' as WorkspaceTab },
              { label: 'Explore', icon: Compass, target: 'recommended', filter: 'All' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'Tasks', icon: ListChecks, target: 'recommended', filter: 'Tasks' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'Learn', icon: GraduationCap, target: 'recommended', filter: 'Learn' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'Partner', icon: Users, target: 'recommended', filter: 'Partner' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'Rent', icon: Camera, target: 'recommended', filter: 'Rent' as FilterTab, tab: 'discover' as WorkspaceTab },
              { label: 'My Listings', icon: Briefcase, target: 'workspace-hub', filter: undefined, tab: 'my_listings' as WorkspaceTab },
              { label: 'Transactions', icon: ReceiptText, target: 'workspace-hub', filter: undefined, tab: 'transactions' as WorkspaceTab },
              { label: 'Saved', icon: Bookmark, target: 'saved-section', filter: undefined, tab: undefined },
            ].map((nav) => {
              const Icon = nav.icon;
              const isActive = activeNav === nav.label;
              return (
                <button
                  key={nav.label}
                  type="button"
                  onClick={() => handleNavClick(nav.label, nav.target, nav.filter, nav.tab)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-bold text-sm transition-colors cursor-pointer whitespace-nowrap ${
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
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-bold text-sm text-light-on-surface-variant hover:bg-light-surface transition-colors cursor-pointer whitespace-nowrap ${
                sidebarCollapsed ? 'justify-center' : ''
              }`}
            >
              <MessageSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>Messages</span>}
            </button>

            {isAdmin && (
              <Link
                href="/admin"
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-bold text-sm bg-brand-midnight text-on-brand-midnight hover:bg-brand-purple transition-colors whitespace-nowrap ${
                  sidebarCollapsed ? 'justify-center' : ''
                }`}
              >
                <Shield className="w-4 h-4 shrink-0 text-brand-orange" aria-hidden="true" />
                {!sidebarCollapsed && <span>Admin Console</span>}
              </Link>
            )}
          </nav>
        </div>

        <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => (user ? setProfileModalOpen(true) : signInGoogle().catch(() => {}))}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
          >
            <span className="w-9 h-9 rounded-full bg-brand-midnight text-on-brand-midnight grid place-items-center font-bold text-xs shrink-0">
              {initials}
            </span>
            {!sidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-bold truncate">
                  {user ? firstName : 'Student Member'}
                </span>
                {user ? (
                  <span className="text-xs font-bold text-brand-purple truncate">
                    {isStudentVerified
                      ? 'ID Verified ✓'
                      : profile?.studentVerificationStatus === 'pending'
                        ? 'ID Pending Review'
                        : 'Verify College ID →'}
                  </span>
                ) : (
                  <span className="text-xs font-bold text-brand-purple truncate">
                    Sign in to sync →
                  </span>
                )}
              </div>
            )}
          </button>
          {!sidebarCollapsed && user && (
            <button
              type="button"
              onClick={() => logOut()}
              aria-label="Log out"
              title="Log out"
              className="p-1.5 rounded-full text-light-on-surface-variant hover:text-error hover:bg-light-surface cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Global Persistent Top Navigation Bar (Desktop) */}
        <header className="hidden lg:flex sticky top-0 z-30 bg-light-surface-container/95 backdrop-blur-xs border-b border-light-outline-variant px-8 h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 px-4 py-2 rounded-full bg-light-surface border border-light-outline focus-within:border-brand-purple w-80">
            <Search className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks, tutors, cameras, partners..."
              className="bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-xs font-medium w-full"
            />
          </div>

          <div className="flex items-center gap-2.5">
            {/* Permanent Global + Create Menu */}
            <div className="relative" ref={createMenuRef}>
              <button
                type="button"
                onClick={() => setCreateDropdownOpen((o) => !o)}
                className="px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs hover:bg-brand-purple-deep transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Create</span>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              {createDropdownOpen && (
                <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-light-surface-container border border-light-outline shadow-xl p-2 z-50 flex flex-col gap-1">
                  {CREATE_OPTIONS.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => openCreateWithAction(opt)}
                      className="px-3 py-2 rounded-xl hover:bg-brand-lavender/50 text-left flex items-center justify-between text-xs font-bold cursor-pointer"
                    >
                      <span>{opt.label}</span>
                      <span className="text-[10px] text-brand-purple">{opt.tag}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMessagesOpen(true)}
              className="px-3.5 py-2 rounded-full bg-light-surface border border-light-outline text-xs font-bold inline-flex items-center gap-1.5 hover:border-brand-purple cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5 text-brand-purple" aria-hidden="true" />
              <span>Messages</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                className="px-3.5 py-2 rounded-full bg-brand-lavender text-on-brand-lavender text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {isStudentVerified ? 'Student Verified' : 'Verify College ID'}
                </span>
              </button>
            ) : (
              <Link
                href="/login"
                className="px-4 py-2 rounded-full bg-brand-midnight text-on-brand-midnight text-xs font-bold"
              >
                Sign in
              </Link>
            )}

            {isAdmin && (
              <Link
                href="/admin"
                className="px-3.5 py-2 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold inline-flex items-center gap-1"
              >
                <Shield className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Admin</span>
              </Link>
            )}
          </div>
        </header>

        {/* Mobile Sticky Header */}
        <header className="lg:hidden sticky top-0 z-40 bg-light-surface-container/95 backdrop-blur-xs border-b border-light-outline-variant px-4 h-16 flex items-center justify-between gap-2">
          <BrandLogo href="/" size="sm" />
          <div className="flex items-center gap-1.5">
            {isAdmin && (
              <Link
                href="/admin"
                className="px-2.5 py-1.5 rounded-full bg-brand-orange text-on-brand-orange font-bold text-[11px]"
              >
                Admin
              </Link>
            )}
            {!user ? (
              <Link
                href="/login"
                className="px-3 py-1.5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs whitespace-nowrap"
              >
                Sign in
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setProfileModalOpen(true)}
                className="px-2.5 py-1.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-[11px] cursor-pointer"
              >
                {isStudentVerified ? 'Verified ✓' : 'Verify ID'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              aria-label="Feedback"
              className="px-3 py-1.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs whitespace-nowrap cursor-pointer"
            >
              Feedback
            </button>
          </div>
        </header>

        {/* Main Workspace Body */}
        <main id="top" className="flex-1 p-4 lg:p-8 pb-28 max-w-[1160px] flex flex-col gap-6 lg:gap-7">
          {/* 1. Personalized Welcome Banner */}
          <section className="rounded-3xl bg-brand-midnight text-on-brand-midnight p-5 lg:p-7 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-brand-orange text-on-brand-orange font-bold text-xs uppercase">
                  Campus Discovery
                </span>
                <span className="font-bold text-xs text-brand-lavender">
                  {user
                    ? isStudentVerified
                      ? 'Verified Student Account'
                      : 'Signed in · College ID verification optional for browsing'
                    : 'Preview Mode • Sample Listings Labeled'}
                </span>
              </div>
              <h1 className="font-display text-2xl lg:text-[32px] font-bold">
                Hey, <span>{firstName}</span>! Ready for your next move?
              </h1>
              <p className="text-sm font-medium text-dark-on-surface-variant">
                5% customer + 5% provider fees on paid transactions · ₹0 fee on free Partner meetups
                and normal pre-selection cancellations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href="/onboarding"
                className="px-4 py-2.5 rounded-full bg-dark-surface-container border border-dark-outline font-bold text-xs text-on-brand-midnight hover:border-brand-orange transition-colors whitespace-nowrap"
              >
                Change Goals
              </Link>
              <button
                type="button"
                onClick={() => setAdsOpen(true)}
                className="px-4 py-2.5 rounded-full bg-brand-orange text-on-brand-orange font-bold text-xs hover:opacity-95 transition-opacity inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Megaphone className="w-4 h-4" aria-hidden="true" />
                <span>OUTS11 Ads (₹100/day)</span>
              </button>
            </div>
          </section>

          {/* 2. Workspace Hub Switcher + Module Filter & Action Bars */}
          <section id="workspace-hub" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'discover', label: 'Explore Feed' },
                    { id: 'my_listings', label: `My Listings & Drafts (${myListings.length})` },
                    { id: 'applications', label: `My Applications (${myApplications.length})` },
                    { id: 'transactions', label: `Transactions (${transactions.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setWorkspaceTab(t.id)}
                    className={`px-4 py-2 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                      workspaceTab === t.id
                        ? 'bg-brand-purple text-on-brand-purple'
                        : 'bg-light-surface-container border border-light-outline text-light-on-surface hover:border-brand-purple'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="lg:hidden flex items-center gap-2 px-3.5 py-2 rounded-full bg-light-surface-container border border-light-outline w-full">
                <Search className="w-4 h-4 text-light-on-surface-variant shrink-0" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search listings..."
                  className="bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-xs w-full"
                />
              </div>
            </div>

            {workspaceTab === 'discover' && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div
                  className="flex flex-wrap items-center gap-2"
                  role="tablist"
                  aria-label="Filter by module"
                >
                  {(['All', 'Tasks', 'Learn', 'Rent', 'Partner'] as FilterTab[]).map((tab) => {
                    const active = currentFilter === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setCurrentFilter(tab)}
                        className={`px-4 py-1.5 rounded-full font-bold text-xs transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-brand-midnight text-on-brand-midnight'
                            : 'bg-light-surface-container border border-light-outline text-light-on-surface hover:border-brand-purple'
                        }`}
                      >
                        {tab}
                      </button>
                    );
                  })}
                </div>

                {/* Module-Specific Top-Right Action Bar */}
                <div className="flex flex-wrap items-center gap-2">
                  {(currentFilter === 'All' || currentFilter === 'Tasks') && (
                    <button
                      type="button"
                      onClick={() => openCreateWithAction({ mode: 'post_task' })}
                      className="px-3.5 py-1.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                    >
                      + Post a Task
                    </button>
                  )}
                  {(currentFilter === 'All' || currentFilter === 'Learn') && (
                    <>
                      <button
                        type="button"
                        onClick={() => openCreateWithAction({ mode: 'offer_tutoring' })}
                        className="px-3.5 py-1.5 rounded-full bg-brand-orange text-on-brand-orange text-xs font-bold cursor-pointer"
                      >
                        + Offer Peer Tutoring
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreateWithAction({ mode: 'request_learn' })}
                        className="px-3.5 py-1.5 rounded-full bg-light-surface-container border border-light-outline text-xs font-bold cursor-pointer"
                      >
                        + Request Learning Session
                      </button>
                    </>
                  )}
                  {(currentFilter === 'All' || currentFilter === 'Rent') && (
                    <>
                      <button
                        type="button"
                        onClick={() => openCreateWithAction({ mode: 'list_rent' })}
                        className="px-3.5 py-1.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                      >
                        + List Item for Rent
                      </button>
                      <button
                        type="button"
                        onClick={() => openCreateWithAction({ mode: 'request_rent' })}
                        className="px-3.5 py-1.5 rounded-full bg-light-surface-container border border-light-outline text-xs font-bold cursor-pointer"
                      >
                        + Request Rental Item
                      </button>
                    </>
                  )}
                  {(currentFilter === 'All' || currentFilter === 'Partner') && (
                    <button
                      type="button"
                      onClick={() => openCreateWithAction({ mode: 'find_partner' })}
                      className="px-3.5 py-1.5 rounded-full bg-brand-lavender text-on-brand-lavender border border-light-outline text-xs font-bold cursor-pointer"
                    >
                      + Find a Partner
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* WORKSPACE VIEWS WHEN NON-DISCOVER TAB SELECTED */}
          {workspaceTab === 'my_listings' && (
            <section className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-[22px] font-bold">My Listings &amp; Drafts</h2>
                <button
                  type="button"
                  onClick={() => openCreateWithAction({ mode: 'post_task' })}
                  className="px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
                >
                  + New Listing
                </button>
              </div>
              {myListings.length === 0 ? (
                <div className="rounded-3xl bg-light-surface-container border border-light-outline p-6 text-center text-sm">
                  You haven&apos;t created any listings or drafts yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {myListings.map((item) => (
                    <article
                      key={item.id}
                      onClick={() => setDetailItem(item)}
                      className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col justify-between gap-3 cursor-pointer hover:border-brand-purple"
                    >
                      <div>
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="text-brand-purple uppercase">
                            {item.cat} · {item.status}
                          </span>
                          <span className="font-mono">{item.price}</span>
                        </div>
                        <h3 className="text-base font-bold mt-1">{item.title}</h3>
                        <p className="text-xs text-light-on-surface-variant mt-1 line-clamp-2">
                          {item.description}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-brand-purple">
                        Manage / View Applicants →
                      </span>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {workspaceTab === 'applications' && (
            <section className="flex flex-col gap-4">
              <h2 className="font-headline text-[22px] font-bold">My Applications</h2>
              {myApplications.length === 0 ? (
                <div className="rounded-3xl bg-light-surface-container border border-light-outline p-6 text-center text-sm">
                  No submitted applications yet. Explore listings to apply!
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {myApplications.map((app) => (
                    <div
                      key={app.id}
                      className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-brand-purple uppercase">
                          {app.category} · {app.status}
                        </span>
                        <span className="font-mono text-xs font-bold">
                          Bid {formatInrFromPaise(app.proposedAmountPaise)}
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

          {workspaceTab === 'transactions' && (
            <section className="flex flex-col gap-4">
              <h2 className="font-headline text-[22px] font-bold">
                Active &amp; Completed Transactions (16-State Lifecycle)
              </h2>
              {transactions.length === 0 ? (
                <div className="rounded-3xl bg-light-surface-container border border-light-outline p-6 text-center text-sm">
                  No active transactions yet. Select a performer or have an owner accept your
                  application to start a transaction.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {transactions.map((tx) => (
                    <div
                      key={tx.id}
                      onClick={() => setActiveTx(tx)}
                      className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-2.5 cursor-pointer hover:border-brand-purple"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold">
                          {tx.state}
                        </span>
                        <span className="font-mono text-xs font-bold">
                          Total {formatInrFromPaise(tx.customerTotalPaise)}
                        </span>
                      </div>
                      <h3 className="text-base font-bold">{tx.title}</h3>
                      <p className="text-xs text-light-on-surface-variant">
                        {tx.customerName} ↔ {tx.providerName} · Payment: {tx.paymentStatus}
                      </p>
                      <span className="text-xs font-bold text-brand-purple">
                        Open Transaction Workspace →
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* DISCOVERY FEED CONTENT */}
          {workspaceTab === 'discover' && (
            <>
              {/* 3. Pick Your Next Move */}
              <section className="flex flex-col gap-4">
                <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
                  Pick Your Next Move
                </h2>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
                  <button
                    type="button"
                    onClick={() => setCurrentFilter('Tasks')}
                    className="group text-left rounded-3xl bg-brand-purple text-on-brand-purple p-4 md:p-5 shadow-sm hover:-translate-y-1 hover:shadow-md transition-all flex flex-col justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="px-2.5 py-0.5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs uppercase">
                        Tasks
                      </span>
                      <ArrowUpRight className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-headline text-base md:text-[22px] font-bold leading-snug">
                        Your skills have value.
                      </h3>
                      <p className="font-bold text-xs text-brand-lavender mt-2">
                        Find Paid Tasks →
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCurrentFilter('Learn')}
                    className="group text-left rounded-3xl bg-brand-orange text-on-brand-orange p-4 md:p-5 shadow-sm hover:-translate-y-1 hover:shadow-md transition-all flex flex-col justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="px-2.5 py-0.5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs uppercase">
                        Learn
                      </span>
                      <ArrowUpRight className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-headline text-base md:text-[22px] font-bold leading-snug">
                        Learn something new.
                      </h3>
                      <p className="font-bold text-xs mt-2">Book a Peer Tutor →</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCurrentFilter('Rent')}
                    className="group text-left rounded-3xl bg-brand-lavender text-on-brand-lavender p-4 md:p-5 shadow-sm border border-light-outline hover:-translate-y-1 hover:shadow-md transition-all flex flex-col justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="px-2.5 py-0.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs uppercase">
                        Rent
                      </span>
                      <ArrowUpRight className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-headline text-base md:text-[22px] font-bold leading-snug">
                        Need it? Rent it.
                      </h3>
                      <p className="font-bold text-xs text-brand-purple mt-2">
                        Check Availability →
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCurrentFilter('Partner')}
                    className="group text-left rounded-3xl bg-light-surface-container text-light-on-surface p-4 md:p-5 shadow-sm border border-light-outline hover:-translate-y-1 hover:shadow-md transition-all flex flex-col justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="px-2.5 py-0.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs uppercase">
                        Partner
                      </span>
                      <ArrowUpRight className="w-5 h-5 text-brand-purple" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-headline text-base md:text-[22px] font-bold leading-snug">
                        Find your kind of people.
                      </h3>
                      <p className="font-bold text-xs text-brand-purple mt-2">
                        Find My People →
                      </p>
                    </div>
                  </button>
                </div>
              </section>

              {/* 4. Recommended Opportunities */}
              <section id="recommended" className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
                      Recommended Opportunities
                    </h2>
                    <p className="text-sm font-medium text-light-on-surface-variant">
                      Live campus &amp; sample listings • Click any card to inspect files, apply, or
                      review rupee fees
                    </p>
                  </div>
                  <span className="font-bold text-xs text-brand-purple tabular-nums">
                    {filteredOpportunities.length} listing
                    {filteredOpportunities.length === 1 ? '' : 's'}
                  </span>
                </div>

                {filteredOpportunities.length === 0 ? (
                  <div className="rounded-3xl bg-light-surface-container border border-light-outline p-8 text-center flex flex-col items-center gap-3">
                    <p className="text-base font-bold text-light-on-surface">
                      No listings matched your search.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentFilter('All');
                        setSearchQuery('');
                      }}
                      className="px-5 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs cursor-pointer"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {filteredOpportunities.map((item) => {
                      const isSaved = savedIds.has(sanitizeId(item.id));
                      const badgeClass =
                        item.cat === 'Learn'
                          ? 'bg-brand-orange text-on-brand-orange'
                          : item.cat === 'Rent'
                            ? 'bg-brand-purple text-on-brand-purple'
                            : item.cat === 'Partner'
                              ? 'bg-brand-lavender text-on-brand-lavender'
                              : 'bg-brand-midnight text-on-brand-midnight';

                      return (
                        <article
                          key={item.id}
                          onClick={() => setDetailItem(item)}
                          className="group rounded-3xl bg-light-surface-container border border-light-outline shadow-sm hover:-translate-y-1 hover:shadow-md transition-all overflow-hidden flex flex-col justify-between cursor-pointer"
                        >
                          <div className="relative">
                            {renderCardCover(item)}
                            <span
                              className={`absolute top-3 left-3 px-2.5 py-0.5 rounded-full font-bold text-xs ${badgeClass}`}
                            >
                              {item.badgeLabel}
                            </span>
                            {item.attachments && item.attachments.length > 0 && (
                              <span className="absolute bottom-2.5 left-3 px-2 py-0.5 rounded-full bg-brand-midnight/85 text-on-brand-midnight text-[10px] font-bold">
                                {item.attachments.length} attachment
                                {item.attachments.length === 1 ? '' : 's'}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => void handleToggleSave(item, e)}
                              aria-label={`Save ${item.title}`}
                              className="absolute top-3 right-3 w-9 h-9 rounded-full bg-light-surface-container text-light-on-surface shadow-sm grid place-items-center hover:text-brand-purple cursor-pointer"
                            >
                              <Bookmark
                                className={`w-4 h-4 ${isSaved ? 'fill-brand-purple text-brand-purple' : ''}`}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                          <div className="p-4 flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-xs text-brand-purple">
                                {item.subTag}
                              </span>
                              <span className="font-mono text-sm font-bold tabular-nums">
                                {item.price}
                              </span>
                            </div>
                            <h3 className="text-base font-bold text-light-on-surface">
                              {item.title}
                            </h3>
                            <p className="text-sm font-medium text-light-on-surface-variant">
                              {item.subtitle}
                            </p>
                            <span className="font-bold text-xs text-brand-purple inline-flex items-center gap-1 pt-1">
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

              {/* Approved Live OUTS11 Sponsored Ads Feed */}
              {approvedAds.length > 0 && (
                <section className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-headline text-lg font-bold">Campus Promotions</h2>
                    <button
                      type="button"
                      onClick={() => setAdsOpen(true)}
                      className="text-xs font-bold text-brand-orange hover:underline cursor-pointer"
                    >
                      Advertise from ₹100/day →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {approvedAds.map((ad) => {
                      const creative = ad.mediaAttachments?.[0];
                      const logo = ad.logoAttachment?.[0];
                      return (
                        <a
                          key={ad.id}
                          href={ad.destinationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-3xl bg-light-surface-container border border-light-outline p-4 flex flex-col gap-3 hover:border-brand-orange transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              {logo?.url && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={logo.url}
                                  alt={ad.businessName}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-full object-cover border border-light-outline shrink-0"
                                />
                              )}
                              <span className="text-sm font-bold truncate">{ad.businessName}</span>
                            </div>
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
                                referrerPolicy="no-referrer"
                                className="w-full max-h-48 rounded-2xl object-cover"
                              />
                            ))}
                          <div>
                            <p className="text-sm font-bold">{ad.title}</p>
                            <p className="text-xs text-light-on-surface-variant">{ad.offerText}</p>
                            <span className="text-[11px] font-bold text-brand-purple inline-flex items-center gap-1 mt-1">
                              <span>Visit Offer</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </span>
                          </div>
                        </a>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 5. Feature Discovery Nudges */}
              {(showTeachNudge || showRentNudge) && (
                <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {showTeachNudge && (
                    <div className="rounded-3xl bg-brand-lavender text-on-brand-lavender border border-light-outline p-5 flex items-start justify-between gap-4">
                      <div className="flex flex-col gap-1.5">
                        <span className="font-bold text-xs text-brand-purple uppercase">
                          Discover New Skills
                        </span>
                        <h3 className="text-base font-bold">
                          Good at a skill? You could teach it too.
                        </h3>
                        <p className="text-sm font-medium text-light-on-surface-variant">
                          Upload your intro video, study PDFs, and notes for 1:1 sessions.
                        </p>
                        <button
                          type="button"
                          onClick={() => openCreateWithAction({ mode: 'offer_tutoring' })}
                          className="mt-2 px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs w-fit cursor-pointer"
                        >
                          Teach &amp; Earn →
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowTeachNudge(false)}
                        aria-label="Dismiss suggestion"
                        className="p-1 text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {showRentNudge && (
                    <div className="rounded-3xl bg-light-surface-container border border-light-outline p-5 flex items-start justify-between gap-4">
                      <div className="flex flex-col gap-1.5">
                        <span className="font-bold text-xs text-brand-purple uppercase">
                          Rent Instead of Buying
                        </span>
                        <h3 className="text-base font-bold">
                          Have equipment you rarely use? List it for rent.
                        </h3>
                        <p className="text-sm font-medium text-light-on-surface-variant">
                          Upload actual item photos and document handover/return conditions.
                        </p>
                        <button
                          type="button"
                          onClick={() => openCreateWithAction({ mode: 'list_rent' })}
                          className="mt-2 px-4 py-2 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs w-fit cursor-pointer"
                        >
                          Earn From My Stuff →
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowRentNudge(false)}
                        aria-label="Dismiss suggestion"
                        className="p-1 text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}

          {/* 6. Saved Opportunities, Quick Transactions, and Ads/Verification Updates */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div
              id="saved-section"
              className="rounded-3xl bg-light-surface-container border border-light-outline p-5 shadow-sm flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Saved Items</h2>
                <span className="px-2.5 py-0.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs tabular-nums">
                  {savedItems.length} saved
                </span>
              </div>
              {savedItems.length === 0 ? (
                <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant text-center flex flex-col items-center gap-2 flex-1 justify-center">
                  <Bookmark className="w-6 h-6 text-brand-purple" aria-hidden="true" />
                  <p className="text-xs font-medium text-light-on-surface-variant">
                    Tap the bookmark icon on any card to save it for later.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {savedItems.map((saved) => (
                    <div
                      key={saved.listingId}
                      className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-bold truncate">{saved.title}</span>
                      <span className="font-mono text-xs font-bold tabular-nums text-brand-purple shrink-0">
                        {saved.priceLabel}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div
              id="activity-section"
              className="rounded-3xl bg-light-surface-container border border-light-outline p-5 shadow-sm flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Recent Transactions</h2>
                <button
                  type="button"
                  onClick={() => setWorkspaceTab('transactions')}
                  className="text-xs font-bold text-brand-purple hover:underline cursor-pointer"
                >
                  View all →
                </button>
              </div>
              {transactions.length === 0 ? (
                <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2 flex-1 justify-center">
                  <p className="text-xs font-medium text-light-on-surface-variant">
                    Accepted applications create escrow-tracked 16-state transactions here.
                  </p>
                  <button
                    type="button"
                    onClick={() => openCreateWithAction({ mode: 'post_task' })}
                    className="px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs w-fit cursor-pointer"
                  >
                    Post a Task
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {transactions.slice(0, 3).map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setActiveTx(tx)}
                      className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant text-left hover:border-brand-purple cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-brand-purple">{tx.state}</span>
                        <span className="font-mono text-xs font-bold">
                          {formatInrFromPaise(tx.baseAmountPaise)}
                        </span>
                      </div>
                      <p className="text-xs font-bold truncate mt-0.5">{tx.title}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              id="messages-section"
              className="rounded-3xl bg-light-surface-container border border-light-outline p-5 shadow-sm flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Messages &amp; Campaigns</h2>
                <button
                  type="button"
                  onClick={() => setMessagesOpen(true)}
                  className="text-xs font-bold text-brand-purple hover:underline cursor-pointer"
                >
                  Open Inbox →
                </button>
              </div>
              <div className="p-3 rounded-2xl bg-brand-lavender/60 border border-light-outline-variant flex flex-col gap-1">
                <span className="font-bold text-xs text-brand-purple flex items-center gap-1">
                  <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>College Verification Status</span>
                </span>
                <p className="text-xs font-medium text-light-on-surface">
                  Status:{' '}
                  <strong className="uppercase">
                    {profile?.studentVerificationStatus || 'unverified'}
                  </strong>
                  .{' '}
                  {user && !isStudentVerified && (
                    <button
                      type="button"
                      onClick={() => setProfileModalOpen(true)}
                      className="text-brand-purple font-bold underline cursor-pointer ml-1"
                    >
                      Submit Student ID
                    </button>
                  )}
                </p>
              </div>

              {myAds.slice(0, 3).map((ad) => (
                <div
                  key={ad.id}
                  className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">Ad · {ad.businessName}</p>
                      <span className="text-[11px] text-light-on-surface-variant block truncate">
                        {ad.moderationStatus === 'pending'
                          ? 'Pending moderation review'
                          : ad.moderationStatus === 'rejected'
                            ? `Rejected: ${ad.moderationNote || 'Policy'}`
                            : ad.paymentStatus === 'dev_mock_paid'
                              ? 'Approved · DEV MOCK PAID (No Real Money)'
                              : ad.paymentStatus === 'verified'
                                ? 'Approved · Razorpay Verified'
                                : 'Approved Sponsored Ad · Payment Unpaid'}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-brand-orange/20 border border-brand-orange font-bold text-[10px] shrink-0">
                      Sponsored
                    </span>
                  </div>
                  {user &&
                    ad.moderationStatus === 'approved' &&
                    ad.paymentStatus !== 'verified' &&
                    ad.paymentStatus !== 'dev_mock_paid' &&
                    gatewayMode.devMockEnabled && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const idToken = await user.getIdToken();
                            const res = await fetch('/api/payments/mock/complete', {
                              method: 'POST',
                              headers: {
                                'Content-Type': 'application/json',
                                Authorization: `Bearer ${idToken}`,
                              },
                              body: JSON.stringify({
                                transactionId: ad.id,
                                purpose: 'ad',
                                action: 'pay',
                              }),
                            });
                            if (!res.ok) {
                              showToast('Dev mock ad payment unavailable.');
                              return;
                            }
                            await updateDoc(doc(db, 'adCampaigns', ad.id), {
                              paymentMode: 'dev_mock',
                              paymentStatus: 'dev_mock_paid',
                              updatedAt: serverTimestamp(),
                            });
                            setMyAds((prev) =>
                              prev.map((x) =>
                                x.id === ad.id
                                  ? { ...x, paymentMode: 'dev_mock', paymentStatus: 'dev_mock_paid' }
                                  : x
                              )
                            );
                            showToast('DEV MOCK ad payment recorded (no real money charged).');
                          } catch {
                            showToast('Could not simulate dev mock ad payment.');
                          }
                        }}
                        className="px-3 py-1 rounded-full bg-brand-orange text-on-brand-orange text-[11px] font-bold w-fit cursor-pointer"
                      >
                        Simulate Dev Mock Ad Pay ({formatInrFromPaise(ad.totalPaise)})
                      </button>
                    )}
                </div>
              ))}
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
          className="flex flex-col items-center gap-0.5 text-brand-purple cursor-pointer"
        >
          <Home className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Home</span>
        </button>
        <button
          type="button"
          onClick={() => handleNavClick('Explore', 'recommended', 'All', 'discover')}
          className="flex flex-col items-center gap-0.5 text-light-on-surface-variant cursor-pointer"
        >
          <Compass className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Explore</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileCreateOpen(true)}
          aria-label="Create action"
          className="flex flex-col items-center justify-center cursor-pointer"
        >
          <span className="w-11 h-11 rounded-full bg-brand-purple text-on-brand-purple shadow-md grid place-items-center">
            <Plus className="w-6 h-6" aria-hidden="true" />
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMessagesOpen(true)}
          className="flex flex-col items-center gap-0.5 text-light-on-surface-variant cursor-pointer"
        >
          <MessageSquare className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Messages</span>
        </button>
        <button
          type="button"
          onClick={() => (user ? setProfileModalOpen(true) : signInGoogle().catch(() => {}))}
          className="flex flex-col items-center gap-0.5 text-light-on-surface-variant cursor-pointer"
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
              <h3 className="font-headline text-lg font-bold">Create on OUTS11</h3>
              <button
                type="button"
                onClick={() => setMobileCreateOpen(false)}
                className="p-1.5 rounded-full hover:bg-light-surface"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            {CREATE_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => openCreateWithAction(opt)}
                className="p-3 rounded-2xl bg-light-surface border border-light-outline flex items-center justify-between text-xs font-bold cursor-pointer"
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
          showToast(
            isDraft
              ? 'Saved as Draft ✓'
              : `${item.title} published ✓`
          );
          triggerQuickFeedback(
            isDraft ? 'Draft saved! How was the flow?' : 'Listing published! How was it?',
            'listing_publish'
          );
        }}
      />

      <AdsCampaignModal
        open={adsOpen}
        onClose={() => setAdsOpen(false)}
        onSubmitted={() => {
          void refreshMarketplaceData();
          showToast('Advertisement submitted for moderation review ✓');
          triggerQuickFeedback('Ad submitted for moderation! How was the setup?', 'ads_submit');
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
          triggerQuickFeedback('Performer selected! How was the review flow?', 'transaction_start');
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
            triggerQuickFeedback(`Moved to ${st}! Any issues?`, `tx_${st}`);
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
          showToast('Thanks for letting us know!');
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
