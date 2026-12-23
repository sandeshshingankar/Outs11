import Link from 'next/link';

interface BrandLogoProps {
  href?: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'light' | 'dark' | 'register';
  hideText?: boolean;
}

export function BrandLogo({
  href = '/',
  size = 'md',
  variant = 'light',
  hideText = false,
}: BrandLogoProps) {
  const iconSize = size === 'lg' ? 40 : size === 'sm' ? 30 : 34;

  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-purple rounded whitespace-nowrap"
      aria-label="OUTS11 Home"
    >
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <defs>
          <linearGradient
            id={`outsLogo_${variant}_${size}`}
            x1="0"
            y1="0"
            x2="40"
            y2="40"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor={variant === 'light' ? '#6025E8' : '#7138EF'} />
            <stop offset="100%" stopColor="#FF8500" />
          </linearGradient>
        </defs>
        <rect
          width="40"
          height="40"
          rx="12"
          fill={`url(#outsLogo_${variant}_${size})`}
          stroke={variant === 'register' ? '#FFF9EE' : '#191522'}
          strokeWidth={variant === 'register' ? '1.5' : '1.5'}
        />
        <ellipse
          cx="20"
          cy="22"
          rx="12.5"
          ry="5"
          transform="rotate(-18 20 22)"
          stroke="#FFF9EE"
          strokeWidth="1.8"
        />
        <path d="M20 9L29.5 14L20 18.5L10.5 14L20 9Z" fill="#FFF9EE" />
        <path
          d="M15 16.5V20.5C15 22.2 17.2 23.5 20 23.5C22.8 23.5 25 22.2 25 20.5V16.5"
          stroke="#FFF9EE"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M26 27L31 22M31 22H27M31 22V26"
          stroke="#191522"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {!hideText && (
        <span
          className={`font-display font-extrabold tracking-tight whitespace-nowrap ${
            size === 'lg' ? 'text-[22px]' : 'text-[18px]'
          } ${variant === 'dark' || variant === 'register' ? 'text-on-brand-midnight' : 'text-light-on-surface'}`}
        >
          OUTS
          {variant === 'register' ? (
            <span className="bg-brand-orange text-on-brand-orange border border-brand-midnight px-1.5 rounded-md ml-0.5">
              11
            </span>
          ) : (
            <span
              className={
                variant === 'dark' ? 'text-brand-orange' : 'text-brand-purple'
              }
            >
              11
            </span>
          )}
        </span>
      )}
    </Link>
  );
}
