import { UploadedAttachment } from '@/lib/media-client';
import { TransactionState } from '@/lib/transactions';

export type ModuleCategory = 'Tasks' | 'Learn' | 'Rent' | 'Partner';

export type ImageKey =
  | 'video_editing'
  | 'tutoring'
  | 'rent_gear'
  | 'coding'
  | 'partner'
  | 'design'
  | 'cafe';

export const STITCH_IMAGES = {
  studentCreator:
    'https://lh3.googleusercontent.com/aida/ALJJyrAquJuhYQ1qtxYeb4M9p1evMGwJtWCVGJ2ygh7iaZnW7JX28E4Ec_fBmGiODE-tyhfYO63zJ04LrlTF_fp1Ay04Slr46i5U0LNC5hGnbn1KBKLZMk6r1BET_2kBsB5WyDfZBuJiJAU0vwf5Mwuy9UVzmRuV2QxnkxRUQU_MP1UK_2Fa0QZCfT0x1A9qdOZ6J-2nuGF2XZugkjZ-bhFPKNLjw1VqwS8S1yhQqqR2VLkAeBXdq2dkFsHvzIwsRxexjw',
  campusCollab:
    'https://lh3.googleusercontent.com/aida/ALJJyrDhDWpiUwrWoeOWW2LVd3dHEA1FV9-cKavJFWMw7n1A9Hsu2ncnc7pDGL3U4NJUY98eD03ilizO1a3dgnNOJv5MIw4n890s_-JoxyD3ZQSYPtcBR400Xs3a7BEJgpHOcU909z-ZsRdabjQw2sF6WVX_PVsmvR8_c6oaBpbvHAsCsiqBQof8WdlG954SEMMQv59p6GBsevMmCF2pH-IKlaHXWy5Ew5mO2ZnLKvnjZrlIjOFGyg2638epQ0dLPgs',
  designerPortrait:
    'https://lh3.googleusercontent.com/aida/ALJJyrAq6CxFS9Ob8o_Oo-RabKyUS8lymGvw-VRT2NAE1Pe-BiJaWewreEqP07BBwvayhOEOrCbLyNfOC2y0V7C4zD5UUusGIY9Tja6vG3aoEWv0Gp6beafJ3Ssm1lDbSrcmICFVUI9yo-4r_A23eoqbpWsl7s-n6Bel0lfk5lNbCMnfPHViYQ76kEjEnAv86d2qMHSbwvIaMPBegAD7HprwLUhDXRi17RjJ4vxiVej6AZnGIrHiuZrlMM2k-k-2cCGIvF09k4Q',
  learnTutoring:
    'https://lh3.googleusercontent.com/aida/ALJJyrAd4aJBbNzjfS4TdJMgCuF_HV9ZfCIwVEy2N0knAEFr2VFMInuJ1DK2FXajJ13K4ukmQBYq2Szx6F8aaoHncotwibCFnHeYSj3FzaJerrX7VMjl4EPzl_yMPbFdR19yfkQutKKzfnfYPqrE9M18YIxP9hIgna4LAwNhz0scXaIauh_jnY82w-PbADUwdC1M4PD7jZcY1gQVahEaZllda2L42P0n4YhMgu-TQoxWdFhFgJDiKPnYHmcqOU4q8nBGEL0',
  videoEditing:
    'https://lh3.googleusercontent.com/aida/ALJJyrCxjQvB12si5osENYOv2RfFuk7hgh02-DC_C9C58wb2IQtkn8UcIYRvL9J-vz3bkScPu6HFQiTulvoEFoW2nJsni328DP_JmFKjs7UMvxzxQfz6xU3Mc8gFP3kaJPNxSA8jXVvr5MNkRg7goR2Q4fCB-vpCH_8hoeRcPPv7yxi11DO34_o2jpLDrf7L3enxda7WydiamI5uqH-eD-tP5GgDdE_-UP09qfqVR1xU9w21620n2kiPTRvRYzJ_PJA',
  partnerMeetup:
    'https://lh3.googleusercontent.com/aida/ALJJyrALhVLVYhZicWm8vqUHgGLqBDQKTEg6-5W17w5ool5LFf16QdE4Uf5rJip2csoKluOS3qw-8m9GpIy08vKyK0D51qn3GH9HVxVJynj-JTHpRcOPpwPcwbRowx0dRZht5CXibfMah_fVv6xmfSnyq-th7x7aZvFXygosnfQRAHeoMYP4Ci8hO64AB5GcdOuMo35_QHyNroHahJTMfDk6r5WcnTx7x9xXA7bBcL5iyn81juJdJrFLsgYTtqWb7EDLxRc',
  rentGear:
    'https://lh3.googleusercontent.com/aida/ALJJyrAhMZ4LYdTSVvTatQwxT0aQjfqvIAr-0t2IlFmaw_8I9aLd21iTA8-QGflss7ObVPLn6gwkJr6CeYoQ2goc5y5wfpZPn0J-zASsCpxe3uFw_M6dRdE5EBH0uQkxgi-eCWUb8u_74rpB_01avTaY5utXwKS-Gkgtcuqkg7fMnZvPwA1rukFhFIUcMw5-QuozanmRV5QrV1KFcsgo82HBFL_SeJU0qghOZsWI_8UsFPOlqYnQjRUosHGGKEAA',
  adsCafe:
    'https://lh3.googleusercontent.com/aida/ALJJyrABmFy7j419CVr_k_22vjR8bHgGzev5jcYRKvYHOIv96AYnX5WDB1l3K-TpbE_mOvvHjb83MToFd4cD6clUi6qW6nLAby35eJv158QNfFcAHeWS54vf86yocJhd7g95sQvibejMi3fqCX2aBkhILeJbVs_n4XEbER0S1qQOI9gIw5YdEer0vaQUv4xTK9ouO8TYLIrh7sn_Op5wbLLKFivtM_zOEjDdjQCJaI3DQBlU4eEP1av2Mkeh91Y',
  tasksCoding:
    'https://lh3.googleusercontent.com/aida/ALJJyrAghhTVmXCjkVGLsmMRGi5YEK0q2k_8HqjZUAdV6XjXmCAiZBDUz6rkZyRK3GQyzZsP0iHSC1VttgpN1T6urCLKvOQtWij4BwSg4XXYKlQTq3B_843CA_sAALoyJjx3jtfLZIIjn9grVHusX4kyqldMwC85nqFeoppCmfmdFuP-QbIuvM37b079IdtoWkoaCUrqE7sAUUGv8YfMX8BRAnniHZkysPQHclzHhQgLvrR_KImiUCpT7FsPAPd6PJ70',
} as const;

export const IMAGE_BY_KEY: Record<ImageKey, { src: string; alt: string; attribution: string }> = {
  video_editing: {
    src: STITCH_IMAGES.videoEditing,
    alt: 'Student editing video reel on campus',
    attribution: 'OUTS11 Stitch Editorial Asset (Video Editing)',
  },
  tutoring: {
    src: STITCH_IMAGES.learnTutoring,
    alt: 'Peer tutoring session on campus',
    attribution: 'OUTS11 Stitch Editorial Asset (Peer Tutoring)',
  },
  rent_gear: {
    src: STITCH_IMAGES.rentGear,
    alt: 'Illustrative camera and tripod rental gear (Example only — live listings require actual user photos)',
    attribution: 'OUTS11 Stitch Editorial Asset (Rental Example)',
  },
  coding: {
    src: STITCH_IMAGES.tasksCoding,
    alt: 'Student coding on laptop',
    attribution: 'OUTS11 Stitch Editorial Asset (Coding Task)',
  },
  partner: {
    src: STITCH_IMAGES.partnerMeetup,
    alt: 'Campus partner meetup',
    attribution: 'OUTS11 Stitch Editorial Asset (Partner Meetup)',
  },
  design: {
    src: STITCH_IMAGES.designerPortrait,
    alt: 'Student UI designer',
    attribution: 'OUTS11 Stitch Editorial Asset (UI Design)',
  },
  cafe: {
    src: STITCH_IMAGES.adsCafe,
    alt: 'Campus coffee shop and student workspace',
    attribution: 'OUTS11 Stitch Editorial Asset (Local Business Ad)',
  },
};

export interface OpportunityItem {
  id: string;
  ownerId?: string;
  ownerName?: string;
  cat: ModuleCategory;
  listingMode?: 'offer' | 'request';
  badgeLabel: string;
  subTag: string;
  title: string;
  description: string;
  requiredSkills?: string[];
  deliverables?: string;
  deadline?: string;
  deliveryMethod?: 'Online' | 'On-Campus' | 'Hybrid';
  baseAmountPaise: number;
  customerFeePaise: number;
  providerFeePaise: number;
  customerTotalPaise: number;
  providerPayoutPaise: number;
  platformRevenuePaise: number;
  price: string;
  fee: string;
  net: string;
  avail: string;
  subtitle: string;
  cta: string;
  imageKey: ImageKey;
  attachments?: UploadedAttachment[];
  coverFileId?: string;
  isPublic?: boolean;
  isPaused?: boolean;
  status?: 'draft' | 'open' | 'paused' | 'in_progress' | 'completed' | 'cancelled' | 'closed';
  isSample?: boolean;
}

export interface ApplicationRecord {
  id: string;
  listingId: string;
  listingTitle: string;
  listingOwnerId: string;
  applicantId: string;
  applicantName: string;
  category: ModuleCategory;
  proposal: string;
  estimatedDays: number;
  proposedAmountPaise: number;
  netPayoutPaise: number;
  attachments: UploadedAttachment[];
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn';
  createdAt?: string;
}

export interface TransactionRecord {
  id: string;
  listingId: string;
  applicationId?: string;
  title: string;
  category: ModuleCategory;
  customerId: string;
  customerName: string;
  providerId: string;
  providerName: string;
  participantIds: string[];
  state: TransactionState;
  baseAmountPaise: number;
  customerFeePaise: number;
  providerFeePaise: number;
  customerTotalPaise: number;
  providerPayoutPaise: number;
  platformRevenuePaise: number;
  paymentGateway: 'none' | 'dev_mock' | 'razorpay_test' | 'razorpay_live';
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paymentStatus:
    | 'unpaid'
    | 'order_created'
    | 'dev_mock_paid'
    | 'dev_mock_refunded'
    | 'verified'
    | 'refund_processing'
    | 'refunded'
    | 'not_required';
  workAttachments: UploadedAttachment[];
  revisionNotes?: string;
  revisionAttachments: UploadedAttachment[];
  handoverPhotos: UploadedAttachment[];
  returnPhotos: UploadedAttachment[];
  sessionMaterials: UploadedAttachment[];
  cancellationReason?: string;
  cancellationFeePaise?: number;
  history: {
    state: TransactionState;
    actorId: string;
    actorName: string;
    note: string;
    timestamp: string;
  }[];
}

export const SAMPLE_OPPORTUNITIES: OpportunityItem[] = [
  {
    id: 'opp1',
    cat: 'Tasks',
    badgeLabel: 'Sample • Tasks',
    subTag: 'Design & Video',
    title: 'Campus Fest Poster & Reel',
    description:
      'Create an Instagram reel (45–60s) and A3 event poster kit for the annual cultural fest kickoff.',
    requiredSkills: ['Premiere Pro', 'Canva', 'Motion'],
    deliverables: '1 MP4 Reel + 2 A3 print-ready PDFs',
    deadline: 'Due in 3 days',
    deliveryMethod: 'Hybrid',
    baseAmountPaise: 100000,
    customerFeePaise: 5000,
    providerFeePaise: 5000,
    customerTotalPaise: 105000,
    providerPayoutPaise: 95000,
    platformRevenuePaise: 10000,
    price: '₹1,000',
    fee: '5% customer (₹50) + 5% provider (₹50)',
    net: '₹950',
    avail: 'Open • Due in 3 days',
    subtitle: 'Open • Provider payout ₹950',
    cta: 'Apply for Task',
    imageKey: 'video_editing',
    isSample: true,
    ownerName: 'Cultural Council (Example)',
    status: 'open',
  },
  {
    id: 'opp2',
    cat: 'Learn',
    badgeLabel: 'Sample • Learn',
    subTag: 'Peer Tutoring',
    title: 'Python & DSA 1:1 Peer Session',
    description:
      'Hands-on walkthrough of recursion, graphs, and mock coding interview questions with a senior CS mentor.',
    requiredSkills: ['Python', 'Data Structures'],
    deliverables: '1-hour live session + practice PDFs',
    deadline: 'This week',
    deliveryMethod: 'Online',
    baseAmountPaise: 25000,
    customerFeePaise: 1250,
    providerFeePaise: 1250,
    customerTotalPaise: 26250,
    providerPayoutPaise: 23750,
    platformRevenuePaise: 2500,
    price: '₹250/hr',
    fee: '5% learner + 5% tutor',
    net: '₹237.50/hr',
    avail: 'Slots this week',
    subtitle: 'Available • Online or Library',
    cta: 'Book a Session',
    imageKey: 'tutoring',
    isSample: true,
    ownerName: 'Aarav M. (Example)',
    status: 'open',
  },
  {
    id: 'opp3',
    cat: 'Rent',
    badgeLabel: 'Sample • Rent Pilot',
    subTag: 'Camera Gear',
    title: 'Sony Mirrorless + 50mm Lens',
    description:
      'Example listing: Includes 2 charged batteries, 64GB SD card, and compact tripod. Live rentals require actual owner-uploaded photos.',
    deliverables: 'Camera kit + handover condition check',
    deadline: 'Fri–Sun',
    deliveryMethod: 'On-Campus',
    baseAmountPaise: 25000,
    customerFeePaise: 1250,
    providerFeePaise: 1250,
    customerTotalPaise: 26250,
    providerPayoutPaise: 23750,
    platformRevenuePaise: 2500,
    price: '₹250/day',
    fee: '5% renter + 5% lender',
    net: '₹237.50/day',
    avail: 'Available Fri–Sun • Main Gate',
    subtitle: 'Available • Main Gate pickup',
    cta: 'Check Availability',
    imageKey: 'rent_gear',
    isSample: true,
    ownerName: 'Rohan K. (Example)',
    status: 'open',
  },
  {
    id: 'opp4',
    cat: 'Tasks',
    badgeLabel: 'Sample • Tasks',
    subTag: 'Web Dev',
    title: 'React Landing Page Fixes',
    description:
      'Fix mobile responsive grid alignment and add accessible form validation on a 3-section club showcase.',
    requiredSkills: ['React', 'Tailwind CSS', 'TypeScript'],
    deliverables: 'GitHub PR + responsive screenshots',
    deadline: 'Due in 2 days',
    deliveryMethod: 'Online',
    baseAmountPaise: 80000,
    customerFeePaise: 4000,
    providerFeePaise: 4000,
    customerTotalPaise: 84000,
    providerPayoutPaise: 76000,
    platformRevenuePaise: 8000,
    price: '₹800',
    fee: '5% customer (₹40) + 5% provider (₹40)',
    net: '₹760',
    avail: 'Open • 2 days',
    subtitle: 'Open • Provider payout ₹760',
    cta: 'Apply for Task',
    imageKey: 'coding',
    isSample: true,
    ownerName: 'Dev Club (Example)',
    status: 'open',
  },
  {
    id: 'opp5',
    cat: 'Partner',
    badgeLabel: 'Sample • Partner',
    subTag: 'Hackathon',
    title: 'Hackathon Frontend Teammate',
    description:
      'Looking for 1 UI/Next.js builder to join our 3-person Smart India Hackathon team. Meets at Central Library.',
    requiredSkills: ['Next.js', 'Figma'],
    deliverables: 'Team sprint collaboration',
    deadline: 'This weekend',
    deliveryMethod: 'On-Campus',
    baseAmountPaise: 0,
    customerFeePaise: 0,
    providerFeePaise: 0,
    customerTotalPaise: 0,
    providerPayoutPaise: 0,
    platformRevenuePaise: 0,
    price: 'Free',
    fee: '₹0 fee (Free campus partner)',
    net: 'Campus Meetup',
    avail: 'Open • Public library',
    subtitle: 'Open • Public campus meetup',
    cta: 'Join Partner Request',
    imageKey: 'partner',
    isSample: true,
    ownerName: 'Ananya S. (Example)',
    status: 'open',
  },
  {
    id: 'opp6',
    cat: 'Learn',
    badgeLabel: 'Sample • Learn',
    subTag: 'Design',
    title: 'Figma UI Critique 1:1',
    description:
      'Portfolio and mobile flow critique with auto-layout polish and component token cleanup.',
    requiredSkills: ['Figma', 'UI Systems'],
    deliverables: '45-min video review + notes PDF',
    deadline: 'Tomorrow',
    deliveryMethod: 'Online',
    baseAmountPaise: 20000,
    customerFeePaise: 1000,
    providerFeePaise: 1000,
    customerTotalPaise: 21000,
    providerPayoutPaise: 19000,
    platformRevenuePaise: 2000,
    price: '₹200/hr',
    fee: '5% learner + 5% tutor',
    net: '₹190/hr',
    avail: 'Slots tomorrow',
    subtitle: 'Available • Video call',
    cta: 'Book a Session',
    imageKey: 'design',
    isSample: true,
    ownerName: 'Diya R. (Example)',
    status: 'open',
  },
];

export type GoalKey = 'earn' | 'hire' | 'learn' | 'teach' | 'rent' | 'partner';

export const GOAL_DETAILS: Record<
  GoalKey,
  {
    eyebrow: string;
    title: string;
    desc: string;
    cta: string;
    targetFilter: ModuleCategory | 'All';
  }
> = {
  earn: {
    eyebrow: 'Sample Match • Tasks',
    title: 'Campus Fest Poster & Reel (₹1,000)',
    desc: 'Next action: Browse open tasks, review brief details, and submit your proposal with portfolio files.',
    cta: 'Find Paid Tasks',
    targetFilter: 'Tasks',
  },
  hire: {
    eyebrow: 'Next Action • Post a Task',
    title: 'Publish a 4-step task brief in 2 minutes',
    desc: 'Set your rupee budget, attach references, review transparent 5% + 5% fees, and compare applicants.',
    cta: 'Post a Task',
    targetFilter: 'Tasks',
  },
  learn: {
    eyebrow: 'Sample Match • Learn',
    title: 'Python & DSA 1:1 Peer Session (₹250/hr)',
    desc: 'Next action: Pick a verified peer tutor and access session-specific PDFs and study notes.',
    cta: 'Learn Something New',
    targetFilter: 'Learn',
  },
  teach: {
    eyebrow: 'Next Action • Peer Tutor',
    title: 'Share what you know & set your hourly rate',
    desc: 'Upload your tutor intro media and study materials, and teach fellow students 1:1.',
    cta: 'Teach & Earn',
    targetFilter: 'Learn',
  },
  rent: {
    eyebrow: 'Sample Match • Rent Pilot',
    title: 'Sony Mirrorless + 50mm (₹250/day)',
    desc: 'Next action: Rent campus gear or list your own with mandatory real product photos.',
    cta: 'Explore Rent Pilot',
    targetFilter: 'Rent',
  },
  partner: {
    eyebrow: 'Sample Match • Partner',
    title: 'Smart India Hackathon Frontend Teammate',
    desc: 'Next action: Attach hackathon posters or project briefs and find teammates on campus.',
    cta: 'Find My People',
    targetFilter: 'Partner',
  },
};

export const TOUR_STEPS = [
  {
    title: 'OUTS11 Tasks',
    body: 'Post a 4-step task brief with attachments or apply to campus gigs with transparent 5% + 5% rupee pricing.',
  },
  {
    title: 'OUTS11 Learn',
    body: 'Book 1:1 peer tutoring with fellow students and share session-locked PDFs, notes, and slides.',
  },
  {
    title: 'OUTS11 Rent & Partner',
    body: 'List or rent campus gear with real product & handover condition photos, or team up for hackathons.',
  },
  {
    title: 'OUTS11 Ads & Safety',
    body: 'Businesses advertise at ₹100/day (+ GST) after moderation review, clearly labeled Sponsored.',
  },
];

export const POLICY_SUMMARIES: Record<
  'safety' | 'fees' | 'privacy' | 'grievance',
  { title: string; points: string[] }
> = {
  safety: {
    title: 'Safety & Community Guidelines',
    points: [
      'OUTS11 is strictly for 18+ college students. Google login alone does not verify student status—college ID verification is reviewed separately.',
      'Academic cheating, exam impersonation, student lending, and prohibited items are blocked.',
      'Report and block tools are available across listings, chat messages, ads, and attachments.',
    ],
  },
  fees: {
    title: 'Fee & Refund Policy',
    points: [
      'Paid Tasks, Learn, Rent, and paid Partner engagements apply a transparent 5% customer fee + 5% provider fee on the base amount.',
      'Free campus Partner meetups carry ₹0 fees. OUTS11 Ads cost ₹100/day base plus applicable taxes before payment.',
      'Normal cancellations before performer selection carry a ₹0 cancellation fee.',
    ],
  },
  privacy: {
    title: 'Privacy (DPDP Act 2023 Aligned)',
    points: [
      'Only minimal student profile data is collected, with explicit 18+ and policy consent.',
      'Public images strip EXIF/location metadata automatically; private chat, dispute, and verification files are restricted to authorized participants and admins.',
      'You can update your profile or report privacy concerns anytime.',
    ],
  },
  grievance: {
    title: 'Grievance & Student Support',
    points: [
      'Use the persistent Feedback button anywhere in OUTS11 to attach screenshots or flag issues.',
      'Dispute evidence is private to transaction participants and platform administrators.',
      'Never share passwords, OTPs, or card numbers in feedback or chat messages.',
    ],
  },
};
