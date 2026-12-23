import type { Metadata } from 'next';
import './globals.css';
import { FirebaseProvider } from '@/components/FirebaseProvider';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PopupProvider } from '@/components/PopupProvider';

const GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Outfit:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Spline+Sans+Mono:wght@500;700&display=swap';

export const metadata: Metadata = {
  title: 'OUTS11 — COLLEGE LIFE. UPGRADED.',
  description:
    'College life, upgraded — campus tasks, peer tutoring, and student partnerships.',
  openGraph: {
    title: 'OUTS11 — COLLEGE LIFE. UPGRADED.',
    description:
      'College life, upgraded — campus tasks, peer tutoring, and student partnerships.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'OUTS11 — COLLEGE LIFE. UPGRADED.',
    description:
      'College life, upgraded — campus tasks, peer tutoring, and student partnerships.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={GOOGLE_FONTS_HREF} />
      </head>
      <body
        suppressHydrationWarning
        className="bg-light-surface text-light-on-surface font-body antialiased selection:bg-brand-purple selection:text-on-brand-purple"
      >
        <ErrorBoundary>
          <FirebaseProvider>
            <PopupProvider>{children}</PopupProvider>
          </FirebaseProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
