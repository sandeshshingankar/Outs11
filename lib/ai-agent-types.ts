import type { ModuleCategory } from '@/lib/marketplace-data';
import type { CommissionQuote } from '@/lib/commission';

export type AiLanguageCode = 'en' | 'mr' | 'hi' | 'mr-latn';

export interface AiOpportunityPreview {
  id: string;
  title: string;
  category: ModuleCategory;
  priceLabel: string;
  netLabel: string;
  deliveryMethod: string;
  ownerName: string;
  ctaLabel: string;
  isSample?: boolean;
}

export interface AiDraftProposalCard {
  id: string;
  category: ModuleCategory;
  listingMode: 'request' | 'offer';
  title: string;
  description: string;
  subTag: string;
  deliveryMethod: 'Online' | 'On-Campus' | 'Hybrid';
  deadline: string;
  campusArea: string;
  requiresPayment: boolean;
  quote: CommissionQuote;
  formatted: {
    base: string;
    customerFee: string;
    providerFee: string;
    customerTotal: string;
    providerPayout: string;
  };
  disclaimer: string;
  status: 'ready' | 'saved_unpaid' | 'published_free' | 'paid_published';
  savedListingId?: string;
}

export interface AiListingActionCard {
  action: 'cancel_listing' | 'delete_draft' | 'open_listing' | 'open_order';
  listingId: string;
  title: string;
  category: ModuleCategory;
  currentStatus: string;
  fundingStatus?: string;
  customerTotalPaise: number;
  summary: string;
  completed?: boolean;
}

export interface AiEscalationCard {
  reasonCategory:
    | 'payment_dispute'
    | 'fraud_scam'
    | 'account_restriction'
    | 'technical_failure'
    | 'moderation_appeal'
    | 'urgent_safety';
  summary: string;
  recommendedKind: 'Complaint' | 'Callback';
  submittedTicketId?: string;
}

export interface AiNavSuggestion {
  label: string;
  target:
    | 'Tasks'
    | 'Learn'
    | 'Partner'
    | 'My Posts'
    | 'Applications'
    | 'Orders'
    | 'Messages'
    | 'Profile'
    | 'Create Ad'
    | 'Support Desk'
    | 'Trust';
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  attachmentNames?: string[];
  opportunities?: AiOpportunityPreview[];
  draftProposal?: AiDraftProposalCard;
  listingAction?: AiListingActionCard;
  escalation?: AiEscalationCard;
  navSuggestions?: AiNavSuggestion[];
}

export interface AiWorkspaceContextSnapshot {
  firstName?: string;
  studentVerificationStatus?: string;
  isStudentVerified?: boolean;
  myListings?: {
    id: string;
    title: string;
    category: ModuleCategory;
    listingMode?: 'request' | 'offer';
    status?: string;
    fundingStatus?: string;
    fundingGateway?: string;
    baseAmountPaise: number;
    customerTotalPaise: number;
    priceLabel: string;
  }[];
  myApplications?: {
    id: string;
    listingId: string;
    listingTitle: string;
    category: ModuleCategory;
    status: string;
    proposedAmountPaise: number;
  }[];
  transactions?: {
    id: string;
    title: string;
    category: ModuleCategory;
    state: string;
    paymentStatus: string;
    customerTotalPaise: number;
    role: 'customer' | 'provider';
  }[];
  publicListings?: {
    id: string;
    title: string;
    category: ModuleCategory;
    listingMode?: 'request' | 'offer';
    description: string;
    priceLabel: string;
    netLabel: string;
    baseAmountPaise: number;
    deliveryMethod?: string;
    ownerName?: string;
    ctaLabel?: string;
  }[];
}
