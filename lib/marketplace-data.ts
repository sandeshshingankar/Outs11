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
  studentCreator: '/images/student_photographer_portrait.jpg',
  campusCollab: '/images/campus_festival_crew.jpg',
  designerPortrait: '/images/student_tablet_designer.jpg',
  learnTutoring: '/images/campus_peer_tutoring.jpg',
  videoEditing: '/images/campus_video_reel.jpg',
  partnerMeetup: '/images/campus_hackathon_team.jpg',
  rentGear: '/images/campus_gear_study_kit.jpg',
  adsCafe: '/images/campus_cafe_promotion.jpg',
  tasksCoding: '/images/campus_coding_task.jpg',
  pythonStudy: '/images/python_study_desk.jpg',
  podcastAudioKit: '/images/podcast_mic_audio_kit.jpg',
  reactWorkspace: '/images/unsplash_coding_workspace.jpg',
  reactDarkCode: '/images/unsplash_react_dark_code.jpg',
  figmaWireframe: '/images/unsplash_figma_wireframe.jpg',
  premiereTimeline: '/images/unsplash_premiere_edit.jpg',
  videoTimeline: '/images/unsplash_video_timeline.jpg',
  creativeStudio: '/images/campus_design_creative.jpg',
} as const;

export const IMAGE_BY_KEY: Record<ImageKey, { src: string; alt: string; attribution: string }> = {
  video_editing: {
    src: STITCH_IMAGES.videoEditing,
    alt: 'Student editing campus event video reel on laptop',
    attribution: 'OUTS11 Local Campus Visual',
  },
  tutoring: {
    src: STITCH_IMAGES.learnTutoring,
    alt: 'Indian college students collaborating in peer tutoring session',
    attribution: 'OUTS11 Local Campus Visual',
  },
  rent_gear: {
    src: STITCH_IMAGES.rentGear,
    alt: 'Mirrorless camera, 50mm lens, and tripod rental gear',
    attribution: 'OUTS11 Local Campus Visual',
  },
  coding: {
    src: STITCH_IMAGES.tasksCoding,
    alt: 'College student coding web project on laptop',
    attribution: 'OUTS11 Local Campus Visual',
  },
  partner: {
    src: STITCH_IMAGES.partnerMeetup,
    alt: 'Indian college students teaming up for a campus hackathon',
    attribution: 'OUTS11 Local Campus Visual',
  },
  design: {
    src: STITCH_IMAGES.designerPortrait,
    alt: 'Student designer creating posters and UI work on campus',
    attribution: 'OUTS11 Local Campus Visual',
  },
  cafe: {
    src: STITCH_IMAGES.adsCafe,
    alt: 'Campus coffee shop and student hangout spot',
    attribution: 'OUTS11 Local Campus Visual',
  },
};

const SAMPLE_LISTING_VISUALS: Record<string, { src: string; alt: string }> = {
  opp1: {
    src: STITCH_IMAGES.videoEditing,
    alt: 'Student editing cultural fest reel and poster kit on laptop',
  },
  opp2: {
    src: STITCH_IMAGES.pythonStudy,
    alt: 'Python and DSA 1:1 study desk with algorithm notes and code',
  },
  opp3: {
    src: STITCH_IMAGES.rentGear,
    alt: 'Sony mirrorless camera with 50mm lens and tripod gear kit',
  },
  opp4: {
    src: STITCH_IMAGES.reactWorkspace,
    alt: 'React component code open in VS Code on a student laptop',
  },
  opp5: {
    src: STITCH_IMAGES.partnerMeetup,
    alt: 'Student hackathon team collaborating around laptops',
  },
  opp6: {
    src: STITCH_IMAGES.designerPortrait,
    alt: 'Student designer polishing mobile UI wireframes on tablet',
  },
};

const TOPIC_IMAGE_POOLS: Record<
  | 'coding'
  | 'design'
  | 'video'
  | 'tutoring_code'
  | 'tutoring_general'
  | 'rent_camera'
  | 'rent_audio_lab'
  | 'partner',
  { src: string; alt: string }[]
> = {
  coding: [
    { src: STITCH_IMAGES.reactWorkspace, alt: 'React and TypeScript code open on developer laptop' },
    { src: STITCH_IMAGES.reactDarkCode, alt: 'Dark-mode web application code editor on MacBook Pro' },
    { src: STITCH_IMAGES.tasksCoding, alt: 'College student developing software project on laptop' },
  ],
  design: [
    { src: STITCH_IMAGES.designerPortrait, alt: 'Student designer creating posters and mobile UI on tablet' },
    { src: STITCH_IMAGES.figmaWireframe, alt: 'UI/UX wireframes and design sprint sticky notes' },
    { src: STITCH_IMAGES.creativeStudio, alt: 'Graphic design studio setup on campus' },
  ],
  video: [
    { src: STITCH_IMAGES.videoEditing, alt: 'Student editing campus event video reel' },
    { src: STITCH_IMAGES.premiereTimeline, alt: 'Event video clips arranged on editing timeline' },
    { src: STITCH_IMAGES.videoTimeline, alt: 'Multi-track color and audio video editing workspace' },
  ],
  tutoring_code: [
    { src: STITCH_IMAGES.pythonStudy, alt: 'Python and algorithms study session with laptop and notebook' },
    { src: STITCH_IMAGES.tasksCoding, alt: 'Coding mentorship walkthrough on laptop' },
  ],
  tutoring_general: [
    { src: STITCH_IMAGES.learnTutoring, alt: 'Peer tutoring session on university campus' },
    { src: STITCH_IMAGES.pythonStudy, alt: 'Student studying notes and textbook in library' },
  ],
  rent_camera: [
    { src: STITCH_IMAGES.rentGear, alt: 'Mirrorless camera, lens, and tripod available to rent' },
    { src: STITCH_IMAGES.studentCreator, alt: 'Student creator holding mirrorless camera on campus' },
  ],
  rent_audio_lab: [
    { src: STITCH_IMAGES.podcastAudioKit, alt: 'Studio condenser microphone, headphones, ring light, and calculator' },
    { src: STITCH_IMAGES.rentGear, alt: 'Campus equipment kit ready for student rental' },
  ],
  partner: [
    { src: STITCH_IMAGES.partnerMeetup, alt: 'Hackathon teammates collaborating around laptops' },
    { src: STITCH_IMAGES.campusCollab, alt: 'College students connecting on campus quad' },
  ],
};

function stableSeedHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function resolveListingVisual(item: OpportunityItem): {
  src: string;
  alt: string;
  isUserUploaded: boolean;
  coverAttachmentId?: string;
} {
  const coverAtt =
    item.attachments?.find((a) => a.fileId === item.coverFileId && a.kind === 'image') ||
    item.attachments?.find((a) => a.kind === 'image');

  if (coverAtt?.url) {
    return {
      src: coverAtt.url,
      alt: item.title,
      isUserUploaded: true,
      coverAttachmentId: coverAtt.fileId,
    };
  }

  if (SAMPLE_LISTING_VISUALS[item.id]) {
    return {
      ...SAMPLE_LISTING_VISUALS[item.id],
      isUserUploaded: false,
    };
  }

  const haystack = `${item.title} ${item.description} ${item.subTag || ''}`.toLowerCase();
  let poolKey: keyof typeof TOPIC_IMAGE_POOLS = 'coding';

  if (item.cat === 'Rent') {
    const isAudioOrCalc = /mic|podcast|audio|headphone|speaker|ring|light|calc|calculator|lab|ipad|tablet/.test(
      haystack
    );
    poolKey = isAudioOrCalc ? 'rent_audio_lab' : 'rent_camera';
  } else if (item.cat === 'Partner') {
    poolKey = 'partner';
  } else if (item.cat === 'Learn') {
    if (/figma|ui|ux|design|poster|canva|illustrator/.test(haystack)) {
      poolKey = 'design';
    } else if (/python|java|c\+\+|dsa|react|code|coding|web|sql|ml|ai|algo/.test(haystack)) {
      poolKey = 'tutoring_code';
    } else {
      poolKey = 'tutoring_general';
    }
  } else {
    // Tasks
    if (/video|reel|edit|premiere|aftermovie|vlog|shoot|film/.test(haystack)) {
      poolKey = 'video';
    } else if (/poster|design|figma|logo|flyer|canva|ui|ux|wireframe|thumbnail/.test(haystack)) {
      poolKey = 'design';
    } else {
      poolKey = 'coding';
    }
  }

  const pool = TOPIC_IMAGE_POOLS[poolKey];
  const pick = pool[stableSeedHash(`${item.id}|${item.title}`) % pool.length];
  return {
    src: pick.src,
    alt: `${item.title} — ${pick.alt}`,
    isUserUploaded: false,
  };
}

export function inferListingMetadata(
  category: ModuleCategory,
  title: string,
  description: string
): { subTag: string; imageKey: ImageKey; requiredSkills: string[] } {
  const haystack = `${title} ${description}`.toLowerCase();

  if (category === 'Rent') {
    const isCamera = /camera|dslr|sony|canon|lens|tripod|gimbal|mic/.test(haystack);
    return {
      subTag: isCamera ? 'Camera Gear' : 'Campus Gear',
      imageKey: 'rent_gear',
      requiredSkills: [],
    };
  }

  if (category === 'Learn') {
    const isDesign = /figma|design|ui|ux|illustrator|canva|video/.test(haystack);
    const isCode = /python|java|c\+\+|dsa|react|code|web|ml|ai|sql/.test(haystack);
    return {
      subTag: isDesign ? 'Design' : isCode ? 'Coding & DSA' : 'Peer Tutoring',
      imageKey: isDesign ? 'design' : 'tutoring',
      requiredSkills: [],
    };
  }

  if (category === 'Partner') {
    const isHackathon = /hack|sih|build|app|startup|team/.test(haystack);
    return {
      subTag: isHackathon ? 'Hackathon' : 'Campus Meetup',
      imageKey: 'partner',
      requiredSkills: [],
    };
  }

  // Tasks
  const isVideo = /video|reel|edit|premiere|after effects|shoot|vlog/.test(haystack);
  const isDesign = /poster|design|figma|logo|flyer|canva|ui|ux/.test(haystack);
  return {
    subTag: isVideo ? 'Video Editing' : isDesign ? 'Design' : 'Coding & Tasks',
    imageKey: isVideo ? 'video_editing' : isDesign ? 'design' : 'coding',
    requiredSkills: [],
  };
}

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
  campusArea?: string;
  fundingStatus?:
    | 'not_required'
    | 'unpaid'
    | 'dev_mock_paid'
    | 'sandbox_paid'
    | 'under_review'
    | 'expired'
    | 'dev_mock_refunded'
    | 'sandbox_refunded'
    | 'verified'
    | 'refund_processing'
    | 'refunded';
  fundingGateway?:
    | 'none'
    | 'dev_mock'
    | 'upi_gateway'
    | 'upi_gateway_sandbox'
    | 'razorpay_test'
    | 'razorpay_live';
  fundingOrderId?: string;
  fundingPaymentId?: string;
  isPublic?: boolean;
  isPaused?: boolean;
  status?:
    | 'draft'
    | 'awaiting_payment'
    | 'open'
    | 'paused'
    | 'in_progress'
    | 'completed'
    | 'cancelled'
    | 'closed';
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
  paymentGateway:
    | 'none'
    | 'dev_mock'
    | 'upi_gateway'
    | 'upi_gateway_sandbox'
    | 'razorpay_test'
    | 'razorpay_live';
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paymentStatus:
    | 'unpaid'
    | 'order_created'
    | 'under_review'
    | 'expired'
    | 'dev_mock_paid'
    | 'sandbox_paid'
    | 'dev_mock_refunded'
    | 'sandbox_refunded'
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
    description: '45–60s Instagram reel and A3 event poster kit for the cultural fest.',
    deadline: 'Due in 3 days',
    deliveryMethod: 'Hybrid',
    baseAmountPaise: 100000,
    customerFeePaise: 5000,
    providerFeePaise: 5000,
    customerTotalPaise: 105000,
    providerPayoutPaise: 95000,
    platformRevenuePaise: 10000,
    price: '₹1,000',
    fee: '5% customer + 5% provider',
    net: '₹950',
    avail: 'Due in 3 days',
    subtitle: 'Due in 3 days · You earn ₹950',
    cta: 'Apply',
    imageKey: 'video_editing',
    campusArea: 'Main Campus',
    isSample: true,
    ownerName: 'Cultural Council',
    status: 'open',
  },
  {
    id: 'opp2',
    cat: 'Learn',
    listingMode: 'offer',
    badgeLabel: 'Sample • Learn',
    subTag: 'Peer Tutoring',
    title: 'Python & DSA 1:1 Session',
    description: 'Hands-on walkthrough of recursion, graphs, and coding interview prep.',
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
    subtitle: 'Slots this week · Online or Library',
    cta: 'Book Session',
    imageKey: 'tutoring',
    campusArea: 'Central Library',
    isSample: true,
    ownerName: 'Aarav M.',
    status: 'open',
  },
  {
    id: 'opp3',
    cat: 'Rent',
    listingMode: 'offer',
    badgeLabel: 'Sample • Rent',
    subTag: 'Camera Gear',
    title: 'Sony Mirrorless + 50mm Lens',
    description: 'Includes 2 batteries, 64GB SD card, and compact tripod. Main Gate pickup.',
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
    avail: 'Fri–Sun • Main Gate',
    subtitle: 'Fri–Sun • Main Gate',
    cta: 'Rent Item',
    imageKey: 'rent_gear',
    campusArea: 'Main Gate',
    isSample: true,
    ownerName: 'Rohan K.',
    status: 'open',
  },
  {
    id: 'opp4',
    cat: 'Tasks',
    badgeLabel: 'Sample • Tasks',
    subTag: 'Coding',
    title: 'React Landing Page Fixes',
    description: 'Fix mobile grid alignment and form validation on a 3-section club page.',
    deadline: 'Due in 2 days',
    deliveryMethod: 'Online',
    baseAmountPaise: 80000,
    customerFeePaise: 4000,
    providerFeePaise: 4000,
    customerTotalPaise: 84000,
    providerPayoutPaise: 76000,
    platformRevenuePaise: 8000,
    price: '₹800',
    fee: '5% customer + 5% provider',
    net: '₹760',
    avail: 'Due in 2 days',
    subtitle: 'Due in 2 days · You earn ₹760',
    cta: 'Apply',
    imageKey: 'coding',
    campusArea: 'Tech Block',
    isSample: true,
    ownerName: 'Dev Club',
    status: 'open',
  },
  {
    id: 'opp5',
    cat: 'Partner',
    badgeLabel: 'Sample • Partner',
    subTag: 'Hackathon',
    title: 'Hackathon Frontend Teammate',
    description: 'Looking for 1 UI/Next.js builder for our 3-person Smart India Hackathon team.',
    deadline: 'This weekend',
    deliveryMethod: 'On-Campus',
    baseAmountPaise: 0,
    customerFeePaise: 0,
    providerFeePaise: 0,
    customerTotalPaise: 0,
    providerPayoutPaise: 0,
    platformRevenuePaise: 0,
    price: 'Free',
    fee: '₹0 fee',
    net: 'Free',
    avail: 'This weekend • Library',
    subtitle: 'This weekend • Free collab',
    cta: 'Join Team',
    imageKey: 'partner',
    campusArea: 'Central Library',
    isSample: true,
    ownerName: 'Ananya S.',
    status: 'open',
  },
  {
    id: 'opp6',
    cat: 'Learn',
    listingMode: 'offer',
    badgeLabel: 'Sample • Learn',
    subTag: 'Design',
    title: 'Figma UI Critique 1:1',
    description: 'Portfolio and mobile flow critique with auto-layout polish.',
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
    avail: 'Tomorrow',
    subtitle: 'Slots tomorrow · Video call',
    cta: 'Book Session',
    imageKey: 'design',
    campusArea: 'Design Studio',
    isSample: true,
    ownerName: 'Diya R.',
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
    eyebrow: 'Sample • Tasks',
    title: 'Campus Fest Poster & Reel (₹1,000)',
    desc: 'Apply to campus gigs with clear upfront earnings.',
    cta: 'Find Paid Tasks',
    targetFilter: 'Tasks',
  },
  hire: {
    eyebrow: 'Next • Post a Task',
    title: 'Post a task in seconds',
    desc: 'Set your budget, review the total, pay securely, and pick a student.',
    cta: 'Post a Task',
    targetFilter: 'Tasks',
  },
  learn: {
    eyebrow: 'Sample • Learn',
    title: 'Python & DSA 1:1 Peer Session (₹250/hr)',
    desc: 'Learn 1:1 from senior students on your campus.',
    cta: 'Find a Tutor',
    targetFilter: 'Learn',
  },
  teach: {
    eyebrow: 'Next • Teach',
    title: 'Teach what you know 1:1',
    desc: 'Set your hourly rate and availability in one quick step.',
    cta: 'Start Teaching',
    targetFilter: 'Learn',
  },
  rent: {
    eyebrow: 'Sample • Rent',
    title: 'Sony Mirrorless + 50mm (₹250/day)',
    desc: 'Rent campus gear for a day or list your own with real photos.',
    cta: 'Explore Rentals',
    targetFilter: 'Rent',
  },
  partner: {
    eyebrow: 'Sample • Partner',
    title: 'Hackathon Frontend Teammate',
    desc: 'Find teammates for hackathons, clubs, and campus projects.',
    cta: 'Find Partners',
    targetFilter: 'Partner',
  },
};

export const TOUR_STEPS = [
  {
    title: 'OUTS11 Tasks',
    body: 'Post paid tasks or apply to gigs with clear upfront ₹ pricing.',
  },
  {
    title: 'OUTS11 Learn',
    body: 'Teach or book 1:1 peer sessions with shared study files.',
  },
  {
    title: 'OUTS11 Rent & Partner',
    body: 'Rent gear with real photos or team up for hackathons.',
  },
  {
    title: 'OUTS11 Ads',
    body: 'Promote on campus from ₹100/day after moderation approval.',
  },
];

export const POLICY_SUMMARIES: Record<
  'safety' | 'fees' | 'privacy' | 'grievance',
  { title: string; points: string[] }
> = {
  safety: {
    title: 'Safety & Community Guidelines',
    points: [
      'OUTS11 is for 18+ college students. Student ID verification is reviewed separately from login.',
      'Academic cheating, exam proxy work, lending, and prohibited items are not allowed.',
      'Report and block tools are available across listings, chat messages, and ads.',
    ],
  },
  fees: {
    title: 'Fee & Refund Policy',
    points: [
      'Paid Tasks, Learn, Rent, and paid Partner gigs include a 5% customer fee and 5% provider fee.',
      'Free campus Partner meetups have ₹0 fees. OUTS11 Ads start at ₹100/day plus 18% GST.',
      'Cancelling a funded task before selecting a performer gives a full refund with ₹0 cancellation fee.',
    ],
  },
  privacy: {
    title: 'Privacy & Data Practices',
    points: [
      'Only essential profile details are stored with your 18+ consent.',
      'Public photos strip EXIF location metadata automatically; chat, dispute, and callback details stay restricted.',
      'You can update your profile or request deletion via sandesh.shingakar@nmiet.edu.in or /contact#support.',
    ],
  },
  grievance: {
    title: 'Grievance & Student Support',
    points: [
      'Use Feedback anywhere in OUTS11 to attach a screenshot or report a bug.',
      'Dispute files are visible only to transaction participants and platform admins.',
      'Never share passwords, OTPs, or card details in chat.',
    ],
  },
};
