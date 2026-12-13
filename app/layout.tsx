import type { Metadata } from 'next';
import { Outfit, Plus_Jakarta_Sans, Spline_Sans_Mono } from 'next/font/google';
import './globals.css';
import { FirebaseProvider } from '@/components/FirebaseProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-outfit',
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-plus-jakarta',
});

const splineMono = Spline_Sans_Mono({
  subsets: ['latin'],
  weight: ['500', '700'],
  variable: '--font-spline-mono',
});

export const metadata: Metadata = {
  title: 'OUTS11 — COLLEGE LIFE. UPGRADED.',
  description:
    'College life, upgraded — campus tasks, peer tutoring, gear rentals, and student partnerships.',
  openGraph: {
    title: 'OUTS11 — COLLEGE LIFE. UPGRADED.',
    description:
      'College life, upgraded — campus tasks, peer tutoring, gear rentals, and student partnerships.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'OUTS11 — COLLEGE LIFE. UPGRADED.',
    description:
      'College life, upgraded — campus tasks, peer tutoring, gear rentals, and student partnerships.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${outfit.variable} ${plusJakarta.variable} ${splineMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="bg-light-surface text-light-on-surface font-body antialiased selection:bg-brand-purple selection:text-on-brand-purple"
      >
        <ErrorBoundary>
          <FirebaseProvider>{children}</FirebaseProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
