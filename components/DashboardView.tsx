'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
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
  orderBy,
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
import { FeedbackWidget } from '@/components/FeedbackWidget';
import {
  IMAGE_BY_KEY,
  ImageKey,
  ModuleCategory,
  OpportunityItem,
  SAMPLE_OPPORTUNITIES,
} from '@/lib/marketplace-data';

type FilterTab = 'All' | ModuleCategory;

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
  netLabel: string;
  actionType: string;
  status: 'active' | 'completed' | 'cancelled';
  note: string;
}

interface AdCampaignEntry {
  id: string;
  businessName: string;
  offerText: string;
  dailyBudgetInr: number;
  days: number;
  status: 'active' | 'paused';
}

type ListingKind =
  | 'Task Brief'
  | 'Skill Offer'
  | 'Peer Tutoring'
  | 'Rental Item'
  | 'Partner Request';

const KIND_CONFIG: Record<
  ListingKind,
  {
    category: ModuleCategory;
    subTag: string;
    ctaLabel: string;
    imageKey: ImageKey;
    feeRate: number;
    defaultAvail: string;
    priceUnit: string;
  }
> = {
  'Task Brief': {
    category: 'Tasks',
    subTag: 'Student Task',
    ctaLabel: 'Apply for Task',
    imageKey: 'coding',
    feeRate: 0.05,
    defaultAvail: 'Open • Due in 3 days',
    priceUnit: '',
  },
  'Skill Offer': {
    category: 'Tasks',
    subTag: 'Skill Service',
    ctaLabel: 'Request Service',
    imageKey: 'video_editing',
    feeRate: 0.05,
    defaultAvail: 'Available this week',
    priceUnit: '',
  },
  'Peer Tutoring': {
    category: 'Learn',
    subTag: 'Peer Tutoring',
    ctaLabel: 'Book a Session',
    imageKey: 'tutoring',
    feeRate: 0.1,
    defaultAvail: 'Slots this week • Library or Video',
    priceUnit: '/hr',
  },
  'Rental Item': {
    category: 'Rent',
    subTag: 'Rent Pilot',
    ctaLabel: 'Check Availability',
    imageKey: 'rent_gear',
    feeRate: 0,
    defaultAvail: 'Available • Main Gate pickup',
    priceUnit: '/day',
  },
  'Partner Request': {
    category: 'Partner',
    subTag: 'Campus Meetup',
    ctaLabel: 'View Partner Request',
    imageKey: 'partner',
    feeRate: 0,
    defaultAvail: 'Open • Public library',
    priceUnit: '',
  },
};

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
}

export function DashboardView() {
  const searchParams = useSearchParams();
  const { user, authReady, firstName, signInGoogle, logOut } = useFirebase();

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
  const [currentFilter, setCurrentFilter] = useState<FilterTab>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');

  // Marketplace data
  const [communityListings, setCommunityListings] = useState<OpportunityItem[]>([]);
  const [savedItems, setSavedItems] = useState<SavedEntry[]>([]);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [adCampaigns, setAdCampaigns] = useState<AdCampaignEntry[]>([]);

  // Dismissible feature nudges
  const [showTeachNudge, setShowTeachNudge] = useState(true);
  const [showRentNudge, setShowRentNudge] = useState(true);

  // Modals & sheets
  const [detailItem, setDetailItem] = useState<OpportunityItem | null>(null);
  const [detailNote, setDetailNote] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const [createOpen, setCreateOpen] = useState(initialCreateRent);
  const [createStep, setCreateStep] = useState<'pick' | 'form'>(
    initialCreateRent ? 'form' : 'pick'
  );
  const [createKind, setCreateKind] = useState<ListingKind>(
    initialCreateRent ? 'Rental Item' : 'Task Brief'
  );
  const [createTitle, setCreateTitle] = useState('');
  const [createPrice, setCreatePrice] = useState('500');
  const [createAvail, setCreateAvail] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createError, setCreateError] = useState('');
  const [createSaving, setCreateSaving] = useState(false);

  const [adsOpen, setAdsOpen] = useState(initialAds);
  const [adBiz, setAdBiz] = useState('');
  const [adOffer, setAdOffer] = useState('');
  const [adDays, setAdDays] = useState(3);
  const [adError, setAdError] = useState('');
  const [adSaving, setAdSaving] = useState(false);

  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [quickFeedbackVisible, setQuickFeedbackVisible] = useState(false);
  const [quickFeedbackDismissed, setQuickFeedbackDismissed] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  const triggerQuickFeedback = () => {
    if (!quickFeedbackDismissed) setQuickFeedbackVisible(true);
  };

  // Load local guest state if unauthenticated
  useEffect(() => {
    if (user) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const s = localStorage.getItem('outs11_saved');
        if (s) setSavedItems(JSON.parse(s));
        const a = localStorage.getItem('outs11_activities');
        if (a) setActivities(JSON.parse(a));
        const l = localStorage.getItem('outs11_custom_listings');
        if (l) setCommunityListings(JSON.parse(l));
        const c = localStorage.getItem('outs11_ads');
        if (c) setAdCampaigns(JSON.parse(c));
      } catch {
        // ignore
      }
    });
    return () => {
      active = false;
    };
  }, [user]);

  // Load Firestore data once authReady
  useEffect(() => {
    if (!authReady) return;

    // 1. Public listings (works even before sign-in because isPublic == true)
    const loadListings = async () => {
      try {
        const q = query(
          collection(db, 'listings'),
          where('isPublic', '==', true),
          orderBy('createdAt', 'desc'),
          limit(24)
        );
        const snap = await getDocs(q);
        const loaded: OpportunityItem[] = snap.docs.map((d) => {
          const data = d.data();
          const cat = (data.category as ModuleCategory) || 'Tasks';
          return {
            id: d.id,
            cat,
            badgeLabel: `Campus • ${cat}`,
            subTag: data.subTag || cat,
            title: data.title || 'Campus Listing',
            description: data.description || '',
            price: data.priceLabel || '₹0',
            fee: data.feeLabel || '₹0 fee',
            net: data.netLabel || data.priceLabel || '₹0',
            avail: data.availability || 'Open',
            subtitle: `${data.availability || 'Open'} • Net ${data.netLabel || data.priceLabel}`,
            cta: data.ctaLabel || 'View Details',
            imageKey: (data.imageKey as ImageKey) || 'coding',
            isSample: false,
            ownerName: data.ownerName || 'Student',
          };
        });
        setCommunityListings(loaded);
      } catch {
        // Public index may still be warming or empty; sample listings remain visible
      }
    };

    loadListings();

    if (!user) return;
    const uid = sanitizeId(user.uid);

    // 2. Saved items
    const loadSaved = async () => {
      const savedPath = `users/${uid}/saved`;
      try {
        const snap = await getDocs(query(collection(db, 'users', uid, 'saved'), limit(50)));
        const items: SavedEntry[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            listingId: d.id,
            title: data.title,
            category: data.category,
            priceLabel: data.priceLabel,
          };
        });
        setSavedItems(items);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, savedPath);
      }
    };

    // 3. Activities
    const loadActivities = async () => {
      const actPath = 'activities';
      try {
        const q = query(
          collection(db, 'activities'),
          where('userId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(30)
        );
        const snap = await getDocs(q);
        const rows: ActivityEntry[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            listingId: data.listingId,
            title: data.title,
            category: data.category,
            priceLabel: data.priceLabel,
            netLabel: data.netLabel,
            actionType: data.actionType,
            status: data.status,
            note: data.note || '',
          };
        });
        setActivities(rows);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, actPath);
      }
    };

    // 4. Ad campaigns
    const loadCampaigns = async () => {
      const adPath = 'adCampaigns';
      try {
        const q = query(
          collection(db, 'adCampaigns'),
          where('ownerId', '==', uid),
          limit(10)
        );
        const snap = await getDocs(q);
        setAdCampaigns(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              businessName: data.businessName,
              offerText: data.offerText,
              dailyBudgetInr: data.dailyBudgetInr,
              days: data.days,
              status: data.status,
            };
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, adPath);
      }
    };

    loadSaved();
    loadActivities();
    loadCampaigns();
  }, [authReady, user]);

  const allOpportunities = useMemo(() => {
    return [...communityListings, ...SAMPLE_OPPORTUNITIES];
  }, [communityListings]);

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
      const docPath = `users/${uid}/saved/${safeListingId}`;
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
          triggerQuickFeedback();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
      return;
    }

    // Guest localStorage persistence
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
    if (!alreadySaved) triggerQuickFeedback();
  };

  const handleConfirmOpportunityAction = async () => {
    if (!detailItem) return;
    setActionLoading(true);
    const safeListingId = sanitizeId(detailItem.id);
    const noteText = detailNote.trim().slice(0, 300);

    if (user && user.emailVerified) {
      const uid = sanitizeId(user.uid);
      try {
        const docRef = await addDoc(collection(db, 'activities'), {
          userId: uid,
          listingId: safeListingId,
          title: detailItem.title.slice(0, 120),
          category: detailItem.cat,
          priceLabel: detailItem.price.slice(0, 30),
          netLabel: detailItem.net.slice(0, 30),
          actionType: detailItem.cta.slice(0, 40),
          status: 'active',
          note: noteText,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActivities((prev) => [
          {
            id: docRef.id,
            listingId: safeListingId,
            title: detailItem.title,
            category: detailItem.cat,
            priceLabel: detailItem.price,
            netLabel: detailItem.net,
            actionType: detailItem.cta,
            status: 'active',
            note: noteText,
          },
          ...prev,
        ]);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'activities');
      }
    } else {
      const newAct: ActivityEntry = {
        id: `local_${Date.now()}`,
        listingId: safeListingId,
        title: detailItem.title,
        category: detailItem.cat,
        priceLabel: detailItem.price,
        netLabel: detailItem.net,
        actionType: detailItem.cta,
        status: 'active',
        note: noteText,
      };
      setActivities((prev) => {
        const next = [newAct, ...prev];
        try {
          localStorage.setItem('outs11_activities', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }

    setActionLoading(false);
    setDetailItem(null);
    setDetailNote('');
    showToast(`${detailItem.cta} confirmed ✓`);
    triggerQuickFeedback();
  };

  const handleActivityStatus = async (
    act: ActivityEntry,
    nextStatus: 'completed' | 'cancelled'
  ) => {
    if (act.status !== 'active') return;
    if (user && user.emailVerified && !act.id.startsWith('local_')) {
      const docPath = `activities/${act.id}`;
      try {
        await updateDoc(doc(db, 'activities', act.id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }
    }
    setActivities((prev) => {
      const next = prev.map((a) => (a.id === act.id ? { ...a, status: nextStatus } : a));
      if (!user) {
        try {
          localStorage.setItem('outs11_activities', JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });
    showToast(
      nextStatus === 'cancelled'
        ? 'Cancelled with ₹0 cancellation fee'
        : 'Marked as completed ✓'
    );
  };

  // Live Fee Calculation for Create Listing
  const parsedPriceNum = Math.max(0, Number(createPrice) || 0);
  const cfg = KIND_CONFIG[createKind];
  const isFreePartner = createKind === 'Partner Request';
  const feeAmount = isFreePartner ? 0 : Math.round(parsedPriceNum * cfg.feeRate);
  const netAmount = Math.max(0, parsedPriceNum - feeAmount);
  const computedPriceLabel = isFreePartner
    ? 'Free'
    : `₹${parsedPriceNum.toLocaleString('en-IN')}${cfg.priceUnit}`;
  const computedFeeLabel = isFreePartner
    ? 'No fee'
    : feeAmount === 0
      ? '₹0 hidden fees'
      : `₹${feeAmount.toLocaleString('en-IN')} platform fee`;
  const computedNetLabel = isFreePartner
    ? 'Campus Meetup'
    : `₹${netAmount.toLocaleString('en-IN')}${cfg.priceUnit}`;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = createTitle.trim();
    if (trimmedTitle.length < 2) {
      setCreateError('Please enter a clear listing title (at least 2 characters).');
      return;
    }
    setCreateError('');
    setCreateSaving(true);

    const availabilityText = (createAvail.trim() || cfg.defaultAvail).slice(0, 80);
    const descriptionText = createDesc.trim().slice(0, 500);
    const ownerNameClean = (firstName || 'Student').slice(0, 60);

    let createdId = `local_list_${Date.now()}`;

    if (user && user.emailVerified) {
      const uid = sanitizeId(user.uid);
      try {
        const ref = await addDoc(collection(db, 'listings'), {
          ownerId: uid,
          ownerName: ownerNameClean,
          category: cfg.category,
          subTag: cfg.subTag,
          title: trimmedTitle.slice(0, 120),
          description: descriptionText,
          priceLabel: computedPriceLabel,
          feeLabel: computedFeeLabel,
          netLabel: computedNetLabel,
          availability: availabilityText,
          ctaLabel: cfg.ctaLabel,
          imageKey: cfg.imageKey,
          isPublic: true,
          status: 'open',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdId = ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'listings');
      }
    }

    const newItem: OpportunityItem = {
      id: createdId,
      cat: cfg.category,
      badgeLabel: `Campus • ${cfg.category}`,
      subTag: cfg.subTag,
      title: trimmedTitle,
      description: descriptionText || `${createKind} posted by ${ownerNameClean}.`,
      price: computedPriceLabel,
      fee: computedFeeLabel,
      net: computedNetLabel,
      avail: availabilityText,
      subtitle: `${availabilityText} • Net ${computedNetLabel}`,
      cta: cfg.ctaLabel,
      imageKey: cfg.imageKey,
      isSample: false,
      ownerName: ownerNameClean,
    };

    setCommunityListings((prev) => {
      const next = [newItem, ...prev];
      if (!user) {
        try {
          localStorage.setItem('outs11_custom_listings', JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });

    setCreateSaving(false);
    setCreateOpen(false);
    setCreateStep('pick');
    setCreateTitle('');
    setCreateAvail('');
    setCreateDesc('');
    setCurrentFilter('All');
    showToast(`${createKind} published ✓`);
    triggerQuickFeedback();
  };

  const handleCreateAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adBiz.trim().length < 2 || adOffer.trim().length < 4) {
      setAdError('Please enter your business name and a short student offer.');
      return;
    }
    setAdError('');
    setAdSaving(true);

    let campaignId = `local_ad_${Date.now()}`;
    if (user && user.emailVerified) {
      const uid = sanitizeId(user.uid);
      try {
        const ref = await addDoc(collection(db, 'adCampaigns'), {
          ownerId: uid,
          businessName: adBiz.trim().slice(0, 80),
          offerText: adOffer.trim().slice(0, 140),
          dailyBudgetInr: 100,
          days: Math.min(30, Math.max(1, adDays)),
          status: 'active',
          createdAt: serverTimestamp(),
        });
        campaignId = ref.id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'adCampaigns');
      }
    }

    const newCampaign: AdCampaignEntry = {
      id: campaignId,
      businessName: adBiz.trim(),
      offerText: adOffer.trim(),
      dailyBudgetInr: 100,
      days: Math.min(30, Math.max(1, adDays)),
      status: 'active',
    };

    setAdCampaigns((prev) => {
      const next = [newCampaign, ...prev];
      if (!user) {
        try {
          localStorage.setItem('outs11_ads', JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });

    setAdSaving(false);
    setAdsOpen(false);
    setAdBiz('');
    setAdOffer('');
    showToast('Sponsored ad campaign launched (₹100/day) ✓');
  };

  const handleNavClick = (label: string, targetId: string, filter?: FilterTab) => {
    setActiveNav(label);
    if (filter) setCurrentFilter(filter);
    const el = document.getElementById(targetId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openCreateModalWith = (kind?: ListingKind) => {
    if (kind) {
      setCreateKind(kind);
      setCreateStep('form');
    } else {
      setCreateStep('pick');
    }
    setCreateOpen(true);
  };

  const initials = (firstName || 'ST').slice(0, 2).toUpperCase();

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
            onClick={() => openCreateModalWith()}
            className="w-full py-3 px-4 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm shadow-sm hover:bg-brand-purple-deep hover:-translate-y-0.5 transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!sidebarCollapsed && <span>Create Listing</span>}
          </button>

          <nav className="flex flex-col gap-1" aria-label="Workspace navigation">
            {[
              { label: 'Home', icon: Home, target: 'top', filter: undefined },
              { label: 'Explore', icon: Compass, target: 'recommended', filter: 'All' as FilterTab },
              { label: 'Tasks', icon: ListChecks, target: 'recommended', filter: 'Tasks' as FilterTab },
              { label: 'Learn', icon: GraduationCap, target: 'recommended', filter: 'Learn' as FilterTab },
              { label: 'Partner', icon: Users, target: 'recommended', filter: 'Partner' as FilterTab },
              { label: 'Rent', icon: Camera, target: 'recommended', filter: 'Rent' as FilterTab },
              { label: 'Messages', icon: MessageSquare, target: 'messages-section', filter: undefined },
              { label: 'Saved', icon: Bookmark, target: 'saved-section', filter: undefined },
              { label: 'My Activity', icon: ReceiptText, target: 'activity-section', filter: undefined },
            ].map((nav) => {
              const Icon = nav.icon;
              const isActive = activeNav === nav.label;
              return (
                <button
                  key={nav.label}
                  type="button"
                  onClick={() => handleNavClick(nav.label, nav.target, nav.filter)}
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
          </nav>
        </div>

        <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-brand-midnight text-on-brand-midnight grid place-items-center font-bold text-xs shrink-0">
              {initials}
            </span>
            {!sidebarCollapsed && (
              <div className="flex flex-col min-w-0">
                <span className="text-sm font-bold truncate">
                  {user ? firstName : 'Student Member'}
                </span>
                {user ? (
                  <span className="text-xs font-bold text-success truncate">Cloud synced</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => signInGoogle().catch(() => {})}
                    className="text-left text-xs font-bold text-brand-purple hover:underline cursor-pointer truncate"
                  >
                    Sign in to sync →
                  </button>
                )}
              </div>
            )}
          </div>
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

      {/* Mobile Sticky Header */}
      <header className="lg:hidden sticky top-0 z-40 bg-light-surface-container/95 backdrop-blur-xs border-b border-light-outline-variant px-4 h-16 flex items-center justify-between">
        <BrandLogo href="/" size="sm" />
        <div className="flex items-center gap-2">
          {!user && (
            <button
              type="button"
              onClick={() => signInGoogle().catch(() => {})}
              className="px-3 py-1.5 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-xs whitespace-nowrap cursor-pointer"
            >
              Sign in
            </button>
          )}
          <button
            type="button"
            onClick={() => setFeedbackOpen(true)}
            aria-label="Feedback"
            className="px-3 py-1.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs whitespace-nowrap cursor-pointer"
          >
            Feedback
          </button>
        </div>
      </header>

      {/* Main Consumer Discovery Feed */}
      <main id="top" className="flex-1 p-4 lg:p-8 pb-28 max-w-[1160px] flex flex-col gap-6 lg:gap-8">
        {/* 1. Personalized Welcome Banner + Advertiser Entry Point */}
        <section className="rounded-3xl bg-brand-midnight text-on-brand-midnight p-5 lg:p-7 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-brand-orange text-on-brand-orange font-bold text-xs uppercase">
                Campus Discovery
              </span>
              <span className="font-bold text-xs text-brand-lavender">
                {user ? 'Synced with your OUTS11 account' : 'Preview Mode • Sample Listings Labeled'}
              </span>
            </div>
            <h1 className="font-display text-2xl lg:text-[32px] font-bold">
              Hey, <span>{firstName}</span>! Ready for your next move?
            </h1>
            <p className="text-sm font-medium text-dark-on-surface-variant">
              Explore student tasks, peer tutors, gear rentals, and campus partners—or list
              your own in seconds.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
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

        {/* 2. Universal Search + Live Filter Pills */}
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 px-4 py-3 rounded-full bg-light-surface-container border border-light-outline shadow-sm focus-within:border-brand-purple focus-within:ring-2 focus-within:ring-brand-lavender w-full md:max-w-md">
            <Search
              className="w-4 h-4 text-light-on-surface-variant shrink-0"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks, skills, cameras, or partners..."
              className="bg-transparent border-0 p-0 focus:ring-0 focus:outline-none text-sm font-medium w-full"
            />
          </div>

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
                  className={`px-4 py-2 rounded-full font-bold text-xs transition-colors cursor-pointer whitespace-nowrap ${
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
        </section>

        {/* 3. Pick Your Next Move (4 Prominent Visual Discovery Cards) */}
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
                <ArrowUpRight
                  className="w-5 h-5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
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
                <ArrowUpRight
                  className="w-5 h-5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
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
                <ArrowUpRight
                  className="w-5 h-5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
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
                <ArrowUpRight
                  className="w-5 h-5 text-brand-purple transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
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

        {/* 4. Recommended Opportunities (Interactive Marketplace Cards) */}
        <section id="recommended" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[22px] font-bold text-light-on-surface">
                Recommended Opportunities
              </h2>
              <p className="text-sm font-medium text-light-on-surface-variant">
                Campus &amp; sample listings • Click any card to view details &amp; rupee
                breakdown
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
                const imgMeta = IMAGE_BY_KEY[item.imageKey] || IMAGE_BY_KEY.coding;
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
                    onClick={() => {
                      setDetailItem(item);
                      setDetailNote('');
                    }}
                    className="group rounded-3xl bg-light-surface-container border border-light-outline shadow-sm hover:-translate-y-1 hover:shadow-md transition-all overflow-hidden flex flex-col justify-between cursor-pointer"
                  >
                    <div className="relative">
                      <CampusImage
                        src={imgMeta.src}
                        alt={imgMeta.alt}
                        className="w-full h-40"
                      />
                      <span
                        className={`absolute top-3 left-3 px-2.5 py-0.5 rounded-full font-bold text-xs ${badgeClass}`}
                      >
                        {item.badgeLabel}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleToggleSave(item, e)}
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

        {/* 5. Natural Feature Discovery Suggestions (Dismissible) */}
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
                    Peer tutors set their own hourly rate and teach fellow students 1:1.
                  </p>
                  <button
                    type="button"
                    onClick={() => openCreateModalWith('Peer Tutoring')}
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
                    Cameras, scientific calculators, and lab kits are popular for weekend
                    projects.
                  </p>
                  <button
                    type="button"
                    onClick={() => openCreateModalWith('Rental Item')}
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

        {/* 6. Saved Opportunities, Active Tasks & Bookings, and Messages */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Saved & Recently Viewed */}
          <div
            id="saved-section"
            className="rounded-3xl bg-light-surface-container border border-light-outline p-5 shadow-sm flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Saved &amp; Recently Viewed</h2>
              <span className="px-2.5 py-0.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs tabular-nums">
                {savedItems.length} saved
              </span>
            </div>

            <div className="flex flex-col gap-2.5 flex-1">
              {savedItems.length === 0 ? (
                <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant text-center flex flex-col items-center gap-2 flex-1 justify-center">
                  <Bookmark className="w-6 h-6 text-brand-purple" aria-hidden="true" />
                  <p className="text-sm font-medium text-light-on-surface-variant">
                    Tap the bookmark icon on any card to save it for later.
                  </p>
                  <a
                    href="#recommended"
                    className="font-bold text-xs text-brand-purple hover:underline"
                  >
                    Discover Opportunities →
                  </a>
                </div>
              ) : (
                savedItems.map((saved) => (
                  <div
                    key={saved.listingId}
                    className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant flex items-center justify-between gap-2"
                  >
                    <span className="text-sm font-bold truncate">{saved.title}</span>
                    <span className="font-mono text-xs font-bold tabular-nums text-brand-purple shrink-0">
                      {saved.priceLabel}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Active Tasks & Bookings */}
          <div
            id="activity-section"
            className="rounded-3xl bg-light-surface-container border border-light-outline p-5 shadow-sm flex flex-col gap-3"
          >
            <h2 className="text-lg font-bold">Active Tasks &amp; Bookings</h2>
            {activities.length === 0 ? (
              <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2.5 flex-1 justify-center">
                <span className="font-bold text-xs text-brand-purple uppercase">
                  Nothing active yet
                </span>
                <p className="text-sm font-medium text-light-on-surface-variant">
                  Your active tasks, tutoring sessions, and rentals will appear here once you
                  apply, book, or publish a listing.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openCreateModalWith()}
                    className="px-4 py-2 rounded-full bg-brand-purple text-on-brand-purple font-bold text-xs cursor-pointer"
                  >
                    Create My First Listing
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {activities.slice(0, 4).map((act) => (
                  <div
                    key={act.id}
                    className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] font-bold text-brand-purple uppercase">
                          {act.category} • {act.status}
                        </span>
                        <p className="text-sm font-bold truncate">{act.title}</p>
                      </div>
                      <span className="font-mono text-xs font-bold tabular-nums shrink-0">
                        {act.priceLabel}
                      </span>
                    </div>
                    {act.status === 'active' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleActivityStatus(act, 'completed')}
                          className="px-2.5 py-1 rounded-full bg-success-soft text-on-success-soft text-[11px] font-bold cursor-pointer"
                        >
                          Mark Done
                        </button>
                        <button
                          type="button"
                          onClick={() => handleActivityStatus(act, 'cancelled')}
                          className="px-2.5 py-1 rounded-full bg-light-surface-container border border-light-outline text-[11px] font-bold text-light-on-surface-variant hover:text-error cursor-pointer"
                        >
                          Cancel (₹0 fee)
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Messages & Updates */}
          <div
            id="messages-section"
            className="rounded-3xl bg-light-surface-container border border-light-outline p-5 shadow-sm flex flex-col gap-3"
          >
            <h2 className="text-lg font-bold">Messages &amp; Updates</h2>
            <div className="p-3.5 rounded-2xl bg-brand-lavender/60 border border-light-outline-variant flex flex-col gap-1">
              <span className="font-bold text-xs text-brand-purple">OUTS11 Welcome</span>
              <p className="text-sm font-medium text-light-on-surface">
                Verification is optional while browsing—complete it whenever you&apos;re ready
                to transact.
              </p>
            </div>

            {adCampaigns.slice(0, 1).map((ad) => (
              <div
                key={ad.id}
                className="p-3.5 rounded-2xl bg-light-surface border border-light-outline-variant flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">Sponsored • {ad.businessName}</p>
                  <span className="text-xs font-medium text-light-on-surface-variant block truncate">
                    {ad.offerText}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-brand-orange/20 border border-brand-orange font-bold text-[11px] shrink-0">
                  Sponsored
                </span>
              </div>
            ))}

            <div className="p-3.5 rounded-2xl bg-light-surface border border-light-outline-variant flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold">Sponsored • Campus Chai Co.</p>
                <span className="text-xs font-medium text-light-on-surface-variant">
                  15% student discount near Main Gate
                </span>
              </div>
              <span className="px-2 py-0.5 rounded bg-light-surface-container border border-light-outline font-bold text-[11px] shrink-0">
                Sponsored
              </span>
            </div>
          </div>
        </section>
      </main>

      {/* Fixed Mobile Bottom Navigation: Home | Explore | Create | Messages | Profile */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-50 bg-light-surface-container border-t border-light-outline h-16 px-2 grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={() => handleNavClick('Home', 'top')}
          className="flex flex-col items-center gap-0.5 text-brand-purple cursor-pointer"
        >
          <Home className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Home</span>
        </button>
        <button
          type="button"
          onClick={() => handleNavClick('Explore', 'recommended', 'All')}
          className="flex flex-col items-center gap-0.5 text-light-on-surface-variant cursor-pointer"
        >
          <Compass className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Explore</span>
        </button>
        <button
          type="button"
          onClick={() => openCreateModalWith()}
          aria-label="Create listing"
          className="flex flex-col items-center justify-center cursor-pointer"
        >
          <span className="w-11 h-11 rounded-full bg-brand-purple text-on-brand-purple shadow-md grid place-items-center">
            <Plus className="w-6 h-6" aria-hidden="true" />
          </span>
        </button>
        <button
          type="button"
          onClick={() => handleNavClick('Messages', 'messages-section')}
          className="flex flex-col items-center gap-0.5 text-light-on-surface-variant cursor-pointer"
        >
          <MessageSquare className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Messages</span>
        </button>
        <Link
          href="/onboarding"
          className="flex flex-col items-center gap-0.5 text-light-on-surface-variant"
        >
          <User className="w-5 h-5" aria-hidden="true" />
          <span className="font-bold text-[11px]">Profile</span>
        </Link>
      </nav>

      {/* Listing Details Modal (Interactive Rupee Transparency) */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-lg w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-brand-lavender text-on-brand-lavender font-bold text-xs">
                  {detailItem.badgeLabel}
                </span>
                <h3 className="font-headline text-[22px] font-bold mt-2">
                  {detailItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="Close details"
                className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm font-medium text-light-on-surface-variant mb-2">
              {detailItem.avail}
            </p>
            {detailItem.description && (
              <p className="text-sm text-light-on-surface mb-4">{detailItem.description}</p>
            )}
            <div className="p-4 rounded-2xl bg-light-surface border border-light-outline-variant flex flex-col gap-2 mb-4">
              <div className="flex justify-between text-sm">
                <span>Listed Price</span>
                <span className="font-mono tabular-nums font-bold">{detailItem.price}</span>
              </div>
              <div className="flex justify-between text-sm text-light-on-surface-variant">
                <span>Transparent Fee</span>
                <span className="font-mono tabular-nums">{detailItem.fee}</span>
              </div>
              <div className="flex justify-between text-base font-bold pt-2 border-t border-light-outline-variant">
                <span>Estimated Net</span>
                <span className="font-mono tabular-nums text-brand-purple">
                  {detailItem.net}
                </span>
              </div>
            </div>

            <label className="flex flex-col gap-1 text-xs font-bold mb-4">
              <span>Optional message or preferred slot</span>
              <input
                type="text"
                value={detailNote}
                onChange={(e) => setDetailNote(e.target.value)}
                maxLength={300}
                placeholder="e.g., Available after 4 PM near Central Library"
                className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-light-on-surface-variant">
                ₹0 fee on normal cancellations
              </span>
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleConfirmOpportunityAction}
                className="px-6 py-3 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm hover:bg-brand-purple-deep transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {actionLoading ? 'Confirming...' : detailItem.cta}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Listing Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-headline text-[22px] font-bold">
                {createStep === 'pick' ? 'Create a Listing' : `New ${createKind}`}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {createStep === 'pick' ? (
              <div className="grid grid-cols-1 gap-2.5">
                {(
                  [
                    { kind: 'Task Brief', tag: 'Tasks', accent: 'text-brand-purple' },
                    { kind: 'Skill Offer', tag: 'Tasks', accent: 'text-brand-purple' },
                    { kind: 'Peer Tutoring', tag: 'Learn', accent: 'text-brand-orange' },
                    { kind: 'Rental Item', tag: 'Rent Pilot', accent: 'text-brand-purple' },
                    { kind: 'Partner Request', tag: 'Partner', accent: 'text-brand-purple' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => {
                      setCreateKind(opt.kind);
                      setCreateStep('form');
                    }}
                    className="p-3.5 rounded-2xl border border-light-outline hover:border-brand-purple hover:bg-brand-lavender/40 text-left font-bold text-base flex items-center justify-between cursor-pointer"
                  >
                    <span>
                      {opt.kind === 'Task Brief'
                        ? 'Post a Task'
                        : opt.kind === 'Skill Offer'
                          ? 'Offer a Skill'
                          : opt.kind === 'Peer Tutoring'
                            ? 'Offer Peer Tutoring'
                            : opt.kind === 'Rental Item'
                              ? 'List an Item for Rent'
                              : 'Create Partner Request'}
                    </span>
                    <span className={`font-bold text-xs ${opt.accent}`}>{opt.tag}</span>
                  </button>
                ))}
              </div>
            ) : (
              <form onSubmit={handleCreateSubmit} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold">
                  <span>Title</span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder={`e.g., ${
                      createKind === 'Rental Item'
                        ? 'Tripod + Ring Light'
                        : createKind === 'Peer Tutoring'
                          ? 'Calculus II Exam Prep 1:1'
                          : createKind === 'Partner Request'
                            ? 'Campus AI Hackathon Team'
                            : 'Event Poster + Instagram Carousel'
                    }`}
                    className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                  />
                </label>

                {!isFreePartner && (
                  <label className="flex flex-col gap-1 text-xs font-bold">
                    <span>Price in ₹ {cfg.priceUnit ? `(${cfg.priceUnit})` : ''}</span>
                    <input
                      type="number"
                      min={50}
                      max={50000}
                      value={createPrice}
                      onChange={(e) => setCreatePrice(e.target.value)}
                      className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-mono font-bold focus:border-brand-purple focus:outline-none"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-1 text-xs font-bold">
                  <span>Availability / Pickup / Deadline</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={createAvail}
                    onChange={(e) => setCreateAvail(e.target.value)}
                    placeholder={cfg.defaultAvail}
                    className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1 text-xs font-bold">
                  <span>Brief details</span>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={createDesc}
                    onChange={(e) => setCreateDesc(e.target.value)}
                    placeholder="Scope, tools, or campus location..."
                    className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                  />
                </label>

                <div className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant text-xs flex justify-between items-center">
                  <span className="text-light-on-surface-variant">{computedFeeLabel}</span>
                  <span className="font-mono font-bold text-brand-purple tabular-nums">
                    Net: {computedNetLabel}
                  </span>
                </div>

                {createError && <p className="text-xs font-bold text-error">{createError}</p>}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setCreateStep('pick')}
                    className="font-bold text-xs text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
                  >
                    ← Back
                  </button>
                  <button
                    type="submit"
                    disabled={createSaving}
                    className="px-6 py-2.5 rounded-full bg-brand-purple text-on-brand-purple font-bold text-sm hover:bg-brand-purple-deep transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {createSaving ? 'Publishing...' : 'Publish Listing'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* OUTS11 Ads Modal (₹100/day Sponsored Campaign) */}
      {adsOpen && (
        <div
          className="fixed inset-0 z-50 bg-brand-midnight/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setAdsOpen(false)}
        >
          <div
            className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl p-6 max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-brand-orange text-on-brand-orange font-bold text-xs uppercase">
                  OUTS11 Ads • ₹100/day
                </span>
                <h3 className="font-headline text-[22px] font-bold mt-2">
                  Promote to Campus
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAdsOpen(false)}
                aria-label="Close ads modal"
                className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-light-on-surface-variant mb-4">
              Every promotion is clearly labeled Sponsored in the student feed with flat
              ₹100/day transparent pricing.
            </p>
            <form onSubmit={handleCreateAd} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Business or Club Name</span>
                <input
                  type="text"
                  maxLength={80}
                  value={adBiz}
                  onChange={(e) => setAdBiz(e.target.value)}
                  placeholder="e.g., Main Gate Roast Cafe"
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Student Offer</span>
                <input
                  type="text"
                  maxLength={140}
                  value={adOffer}
                  onChange={(e) => setAdOffer(e.target.value)}
                  placeholder="e.g., 20% off cold coffee with college ID"
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-medium focus:border-brand-purple focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold">
                <span>Campaign Days (1–30)</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={adDays}
                  onChange={(e) => setAdDays(Number(e.target.value) || 1)}
                  className="rounded-lg border border-light-outline bg-light-surface px-3 py-2 text-sm font-mono font-bold focus:border-brand-purple focus:outline-none"
                />
              </label>
              <div className="p-3 rounded-2xl bg-light-surface border border-light-outline-variant flex justify-between text-xs font-bold">
                <span>Total Campaign Budget</span>
                <span className="font-mono text-brand-purple tabular-nums">
                  ₹{(Math.min(30, Math.max(1, adDays)) * 100).toLocaleString('en-IN')}
                </span>
              </div>
              {adError && <p className="text-xs font-bold text-error">{adError}</p>}
              <button
                type="submit"
                disabled={adSaving}
                className="py-3 rounded-full bg-brand-midnight text-on-brand-midnight font-bold text-sm hover:bg-brand-purple transition-colors cursor-pointer disabled:opacity-60"
              >
                {adSaving ? 'Launching...' : 'Launch Sponsored Ad'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Contextual Top-Right Feedback Card */}
      {quickFeedbackVisible && (
        <div className="fixed top-5 right-5 z-50 w-80 rounded-3xl bg-light-surface-container border border-light-outline shadow-lg p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-base font-bold">All done! How was your experience?</p>
            <button
              type="button"
              onClick={() => {
                setQuickFeedbackDismissed(true);
                setQuickFeedbackVisible(false);
              }}
              aria-label="Dismiss"
              className="text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setQuickFeedbackDismissed(true);
                setQuickFeedbackVisible(false);
                showToast('Thanks for the feedback!');
              }}
              className="px-3 py-1.5 rounded-full bg-success-soft text-on-success-soft font-bold text-xs cursor-pointer"
            >
              Smooth and easy
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickFeedbackDismissed(true);
                setQuickFeedbackVisible(false);
                setFeedbackOpen(true);
              }}
              className="px-3 py-1.5 rounded-full bg-error-soft text-on-error-soft font-bold text-xs cursor-pointer"
            >
              I faced a problem
            </button>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-20 right-6 z-50 px-4 py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight shadow-lg font-bold text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-brand-orange shrink-0" aria-hidden="true" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Persistent Universal Feedback Button & Modal (hidden float on mobile since mobile header has Feedback) */}
      <div className="hidden lg:block">
        <FeedbackWidget
          openExternal={feedbackOpen}
          onOpenChange={setFeedbackOpen}
          onSubmitted={(msg) => showToast(msg)}
        />
      </div>
      <div className="lg:hidden">
        <FeedbackWidget
          openExternal={feedbackOpen}
          onOpenChange={setFeedbackOpen}
          hideFloatingButton
          onSubmitted={(msg) => showToast(msg)}
        />
      </div>
    </div>
  );
}
