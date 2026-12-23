export * from '@/lib/marketplace-data';

export const PARTNER_CATEGORIES = [
  'Movies and Entertainment', 'Travel and Trips', 'Sports and Fitness',
  'Study Partner', 'Hackathons and Projects', 'Events and Festivals',
  'Gaming', 'Food and Hangouts', 'Photography and Content Creation',
  'Startup and Business', 'Skill Exchange', 'Music and Dance', 'Other'
] as const;
export type PartnerCategory = typeof PARTNER_CATEGORIES[number];

export const PARTNER_EXAMPLE_REQUESTS = [
  {title:'Movie this weekend', category:'Movies and Entertainment', participants:1, availability:'This weekend'},
  {title:'Weekend trek group', category:'Travel and Trips', participants:3, availability:'Sunday morning'},
  {title:'Badminton partner on campus', category:'Sports and Fitness', participants:1, availability:'Weekday evenings'},
  {title:'GATE study partner', category:'Study Partner', participants:1, availability:'After class'},
  {title:'Developer for a hackathon', category:'Hackathons and Projects', participants:1, availability:'Next weekend'}
] as const satisfies ReadonlyArray<{title:string;category:PartnerCategory;participants:number;availability:string}>;

export function isPartnerPaidEligibleCategory(category: string) {
  return category === 'Skill Exchange';
}

export function formatParticipantsDeliverable(count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 50) throw new RangeError('Choose 1 to 50 participants.');
  return 'Participants needed: ' + count;
}

export function parseParticipantsFromDeliverables(value?: string) {
  const m = /^Participants needed: ([1-9]|[1-4][0-9]|50)$/im.exec(value ?? '');
  return m ? Number(m[1]) : undefined;
}

