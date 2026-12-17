'use client';

import React from 'react';
import Link from 'next/link';
import { BrandLogo } from '@/components/BrandLogo';
import { useFirebase } from '@/components/FirebaseProvider';

export type PublicRouteKey = 'terms' | 'privacy' | 'refund-policy' | 'contact';

interface PublicHeaderProps {
  currentRoute: PublicRouteKey;
}

const NAV_LINKS: { key: PublicRouteKey | 'home'; href: string; label: string }[] = [
  { key: 'home', href: '/', label: 'Home' },
  { key: 'terms', href: '/terms', label: 'Terms' },
  { key: 'privacy', href: '/privacy', label: 'Privacy' },
  { key: 'refund-policy', href: '/refund-policy', label: 'Refunds' },
  { key: 'contact', href: '/contact', label: 'Contact' },
];

export function PublicHeader({ currentRoute }: PublicHeaderProps) {
  const { user } = useFirebase();

  return (
    <header className="sticky top-0 z-40 bg-light-surface/95 backdrop-blur-xs border-b border-light-outline-variant">
      <div className="max-w-[1120px] mx-auto px-2.5 sm:px-4 md:px-6 h-16 md:h-20 flex items-center justify-between gap-2 md:gap-6">
        <BrandLogo href="/" size="md" />

        <nav
          className="hidden lg:flex items-center gap-1 bg-brand-lavender p-1.5 rounded-full border border-light-outline-variant"
          aria-label="Public pages"
        >
          {NAV_LINKS.map((item) => {
            const isActive = item.key === currentRoute;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className={`px-3.5 py-1.5 rounded-full text-sm font-bold transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-light-surface-container text-brand-purple-deep shadow-xs'
                    : 'text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {user ? (
            <Link
              href="/dashboard"
              className="px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight text-xs sm:text-sm font-bold hover:bg-brand-purple-deep transition-colors whitespace-nowrap shrink-0"
            >
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full border border-light-outline sm:border-transparent text-xs sm:text-sm font-bold text-light-on-surface hover:bg-brand-lavender transition-colors whitespace-nowrap shrink-0"
              >
                Log In
              </Link>
              <Link
                href="/register"
                className="px-3 sm:px-5 py-1.5 sm:py-2.5 rounded-full bg-brand-midnight text-on-brand-midnight text-xs sm:text-sm font-bold hover:bg-brand-purple-deep transition-colors whitespace-nowrap shrink-0"
              >
                Sign Up
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Mobile Secondary Nav for Public Pages */}
      <nav
        className="lg:hidden border-t border-light-outline-variant bg-light-surface-container/80 px-3 py-2 flex items-center gap-1.5 overflow-x-auto"
        aria-label="Mobile public pages"
      >
        {NAV_LINKS.map((item) => {
          const isActive = item.key === currentRoute;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-brand-purple text-on-brand-purple'
                  : 'bg-light-surface text-light-on-surface-variant border border-light-outline-variant hover:text-light-on-surface'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
