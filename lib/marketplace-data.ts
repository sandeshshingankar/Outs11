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

export const IMAGE_BY_KEY: Record<ImageKey, { src: string; alt: string }> = {
  video_editing: {
    src: STITCH_IMAGES.videoEditing,
    alt: 'Student editing video reel on campus',
  },
  tutoring: {
    src: STITCH_IMAGES.learnTutoring,
    alt: 'Peer tutoring session on campus',
  },
  rent_gear: {
    src: STITCH_IMAGES.rentGear,
    alt: 'Camera and tripod rental gear',
  },
  coding: {
    src: STITCH_IMAGES.tasksCoding,
    alt: 'Student coding on laptop',
  },
  partner: {
    src: STITCH_IMAGES.partnerMeetup,
    alt: 'Campus partner meetup',
  },
  design: {
    src: STITCH_IMAGES.designerPortrait,
    alt: 'Student UI designer',
  },
  cafe: {
    src: STITCH_IMAGES.adsCafe,
    alt: 'Campus coffee shop and student workspace',
  },
};

export interface OpportunityItem {
  id: string;
  cat: ModuleCategory;
  badgeLabel: string;
  subTag: string;
  title: string;
  description: string;
  price: string;
  fee: string;
  net: string;
  avail: string;
  subtitle: string;
  cta: string;
  imageKey: ImageKey;
  isSample?: boolean;
  ownerName?: string;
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
    price: '₹1,000',
    fee: '₹50 platform fee',
    net: '₹950',
    avail: 'Open • Due in 3 days',
    subtitle: 'Open • Est. payout ₹950',
    cta: 'Apply for Task',
    imageKey: 'video_editing',
    isSample: true,
    ownerName: 'Cultural Council',
  },
  {
    id: 'opp2',
    cat: 'Learn',
    badgeLabel: 'Sample • Learn',
    subTag: 'Peer Tutoring',
    title: 'Python & DSA 1:1 Peer Session',
    description:
      'Hands-on walkthrough of recursion, graphs, and mock coding interview questions with a senior CS mentor.',
    price: '₹250/hr',
    fee: '₹25 platform fee',
    net: '₹225/hr',
    avail: 'Slots this week',
    subtitle: 'Available • Online or Library',
    cta: 'Book a Session',
    imageKey: 'tutoring',
    isSample: true,
    ownerName: 'Aarav M.',
  },
  {
    id: 'opp3',
    cat: 'Rent',
    badgeLabel: 'Sample • Rent Pilot',
    subTag: 'Camera Gear',
    title: 'Sony Mirrorless + 50mm Lens',
    description:
      'Includes 2 charged batteries, 64GB SD card, and compact tripod. Handover at Main Gate with student ID.',
    price: '₹250/day',
    fee: '₹0 hidden fees',
    net: '₹250/day',
    avail: 'Available Fri–Sun',
    subtitle: 'Available • Main Gate pickup',
    cta: 'Check Availability',
    imageKey: 'rent_gear',
    isSample: true,
    ownerName: 'Rohan K.',
  },
  {
    id: 'opp4',
    cat: 'Tasks',
    badgeLabel: 'Sample • Tasks',
    subTag: 'Web Dev',
    title: 'React Landing Page Fixes',
    description:
      'Fix mobile responsive grid alignment and add accessible form validation on a 3-section club showcase.',
    price: '₹800',
    fee: '₹40 platform fee',
    net: '₹760',
    avail: 'Open • 2 days',
    subtitle: 'Open • Est. payout ₹760',
    cta: 'View Task',
    imageKey: 'coding',
    isSample: true,
    ownerName: 'Dev Club',
  },
  {
    id: 'opp5',
    cat: 'Partner',
    badgeLabel: 'Sample • Partner',
    subTag: 'Hackathon',
    title: 'Hackathon Frontend Teammate',
    description:
      'Looking for 1 UI/Next.js builder to join our 3-person Smart India Hackathon team. Meets at Central Library.',
    price: 'Free',
    fee: 'No fee',
    net: 'Campus Meetup',
    avail: 'Open • Public library',
    subtitle: 'Open • Public campus meetup',
    cta: 'View Partner Request',
    imageKey: 'partner',
    isSample: true,
    ownerName: 'Ananya S.',
  },
  {
    id: 'opp6',
    cat: 'Learn',
    badgeLabel: 'Sample • Learn',
    subTag: 'Design',
    title: 'Figma UI Critique 1:1',
    description:
      'Portfolio and mobile flow critique with auto-layout polish and component token cleanup.',
    price: '₹200/hr',
    fee: '₹20 platform fee',
    net: '₹180/hr',
    avail: 'Slots tomorrow',
    subtitle: 'Available • Video call',
    cta: 'Book a Session',
    imageKey: 'design',
    isSample: true,
    ownerName: 'Diya R.',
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
    desc: 'Next action: Browse open tasks, review brief details, and submit your proposal.',
    cta: 'Find Paid Tasks',
    targetFilter: 'Tasks',
  },
  hire: {
    eyebrow: 'Next Action • Post a Task',
    title: 'Publish a 5-step task brief in 2 minutes',
    desc: 'Set your rupee budget, deadline, and compare verified student applicants.',
    cta: 'Post a Task',
    targetFilter: 'Tasks',
  },
  learn: {
    eyebrow: 'Sample Match • Learn',
    title: 'Python & DSA 1:1 Peer Session (₹250/hr)',
    desc: 'Next action: Pick a verified peer tutor and schedule a campus or video session.',
    cta: 'Learn Something New',
    targetFilter: 'Learn',
  },
  teach: {
    eyebrow: 'Next Action • Peer Tutor',
    title: 'Share what you know & set your hourly rate',
    desc: 'Create a peer tutoring listing and teach fellow students on your schedule.',
    cta: 'Teach & Earn',
    targetFilter: 'Learn',
  },
  rent: {
    eyebrow: 'Sample Match • Rent Pilot',
    title: 'Sony Mirrorless + 50mm (₹250/day)',
    desc: 'Next action: Check item availability or list your own camera, calculator, or lab kit.',
    cta: 'Explore Rent Pilot',
    targetFilter: 'Rent',
  },
  partner: {
    eyebrow: 'Sample Match • Partner',
    title: 'Smart India Hackathon Frontend Teammate',
    desc: 'Next action: Browse public campus meetups and send a partner request.',
    cta: 'Find My People',
    targetFilter: 'Partner',
  },
};

export const TOUR_STEPS = [
  {
    title: 'OUTS11 Tasks',
    body: 'Post a 5-step task brief or apply to campus gigs with transparent rupee pricing before you commit.',
  },
  {
    title: 'OUTS11 Learn',
    body: 'Book 1:1 peer-to-peer sessions with fellow students or teach a subject you already mastered.',
  },
  {
    title: 'OUTS11 Rent & Partner',
    body: 'Rent cameras or lab kits for a day, list your unused gear, or find teammates for hackathons.',
  },
  {
    title: 'OUTS11 Ads & Safety',
    body: 'Local businesses advertise transparently (₹100/day, labeled Sponsored), and you control your privacy.',
  },
];

export const POLICY_SUMMARIES: Record<
  'safety' | 'fees' | 'privacy' | 'grievance',
  { title: string; points: string[] }
> = {
  safety: {
    title: 'Safety & Community Guidelines',
    points: [
      'OUTS11 is strictly for 18+ verified college students.',
      'All in-person gear pickups and partner meetups are encouraged in public campus spaces (Central Library, Main Gate, Student Centre).',
      'Report and block tools are available across listings and messages to keep every interaction accountable.',
    ],
  },
  fees: {
    title: 'Fee & Refund Policy',
    points: [
      'Every listing shows Listed Price, Transparent Platform Fee, and Estimated Net in ₹ before you confirm.',
      'Tasks & Learn sessions charge a small transparent fee (typically 5–10%); Rent Pilot has ₹0 hidden fees.',
      'Normal cancellations before work starts carry a ₹0 cancellation fee.',
    ],
  },
  privacy: {
    title: 'Privacy (DPDP Act 2023 Aligned)',
    points: [
      'Only minimal student profile data is collected, with explicit consent during signup.',
      'Your email and private preferences are isolated to your account and never exposed on public listings.',
      'You can update your campus goals or request profile deletion anytime.',
    ],
  },
  grievance: {
    title: 'Grievance & Student Support',
    points: [
      'Use the persistent Feedback button anywhere in OUTS11 to flag UI, payment, or safety concerns.',
      'Safety reports and payment disputes are prioritized within 24 hours.',
      'Never share passwords, OTPs, or card numbers in feedback or chat messages.',
    ],
  },
};
