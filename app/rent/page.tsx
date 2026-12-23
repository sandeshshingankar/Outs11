import { redirect } from 'next/navigation';

export default function RentRedirectPage() {
  redirect('/dashboard?module=Rent');
}
