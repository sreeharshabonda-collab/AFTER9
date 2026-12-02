import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/** Official AFTER9 interlocking A9 + 9:00 clock monogram */
export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 36, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 120 120"
    fill="none"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <defs>
      <linearGradient id="a9-gold-ui" x1="18" y1="18" x2="102" y2="104" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F7E08B" />
        <stop offset="48%" stopColor="#D4AF37" />
        <stop offset="100%" stopColor="#9A6F04" />
      </linearGradient>
      <linearGradient id="a9-ribbon-ui" x1="20" y1="70" x2="90" y2="30" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#B6861B" />
        <stop offset="55%" stopColor="#F2D06B" />
        <stop offset="100%" stopColor="#D4AF37" />
      </linearGradient>
    </defs>
    {/* Left leg & apex of A */}
    <path d="M20 94 L54 20 L64 36 L34 94 Z" fill="url(#a9-gold-ui)" />
    {/* Inner right leg of A */}
    <path d="M54 34 L71 84 L62 88 L48 46 Z" fill="#B88718" />
    {/* Interlocking 9 loop + sweeping tail */}
    <path
      d="M55 34 C62 18, 92 14, 98 38 C103 58, 86 80, 68 97 L56 97 C71 81, 86 62, 84 44 C82 28, 63 28, 56 42 Z"
      fill="url(#a9-gold-ui)"
    />
    {/* Swooshing crossbar ribbon of A */}
    <path d="M20 94 C34 72, 62 66, 82 72 C64 60, 38 64, 24 85 Z" fill="url(#a9-ribbon-ui)" />
    {/* 9:00 Clock Dial inside the 9 loop */}
    <circle cx="71" cy="44" r="14.5" className="fill-[#0B0B0D]" stroke="url(#a9-gold-ui)" strokeWidth="1.5" />
    <line x1="71" y1="31.5" x2="71" y2="33.5" stroke="#D4AF37" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="77.5" y1="33.5" x2="76.5" y2="35" stroke="#D4AF37" strokeWidth="1.3" strokeLinecap="round" />
    <line x1="83.5" y1="44" x2="81.5" y2="44" stroke="#D4AF37" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="58.5" y1="44" x2="60.5" y2="44" stroke="#D4AF37" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="64.5" y1="33.5" x2="65.5" y2="35" stroke="#D4AF37" strokeWidth="1.3" strokeLinecap="round" />
    {/* 9:00 hands (12 up, 9 left) */}
    <line x1="71" y1="44" x2="71" y2="34.5" stroke="#F5D77A" strokeWidth="2.2" strokeLinecap="round" />
    <line x1="71" y1="44" x2="61.5" y2="44" stroke="#F5D77A" strokeWidth="2.2" strokeLinecap="round" />
    <circle cx="71" cy="44" r="2.2" fill="#F5D77A" />
  </svg>
);
