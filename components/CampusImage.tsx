'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Sparkles } from 'lucide-react';

interface CampusImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
  sizes?: string;
}

export function CampusImage({
  src,
  alt,
  className = '',
  priority = false,
  sizes = '(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw',
}: CampusImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative overflow-hidden bg-gradient-to-br from-brand-lavender via-light-surface-container-high to-brand-orange/20 flex flex-col items-center justify-center p-4 text-center ${className}`}
      >
        <Sparkles className="w-6 h-6 text-brand-purple-deep mb-1.5" aria-hidden="true" />
        <span className="text-xs font-bold text-light-on-surface line-clamp-2 max-w-[180px]">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <Image
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        referrerPolicy="no-referrer"
        priority={priority}
        className="object-cover"
        onError={() => setFailedSrc(src)}
      />
    </div>
  );
}
