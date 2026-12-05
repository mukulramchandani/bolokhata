// src/client/components/layout/BoloKhataLogo.tsx
import React, { useId } from 'react';

interface LogoProps {
  size?: number;
  className?: string;
}

interface MicEmblemProps extends LogoProps {
  rupeeColor?: string;
}

/**
 * Iconic white Microphone + Rupee (₹) cutout mark from the Sonic Lumina logo.
 * Used directly inside circular voice mic orbs and action triggers.
 */
export const BoloKhataMicEmblem: React.FC<MicEmblemProps> = ({
  size = 44,
  className = '',
  rupeeColor = '#047857',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="24 14 80 100"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    {/* Microphone Capsule */}
    <rect x="46" y="20" width="36" height="54" rx="18" fill="#FFFFFF" />
    {/* Mic Stand Arc */}
    <path
      d="M33 58C33 75.1208 46.8792 89 64 89C81.1208 89 95 75.1208 95 58"
      stroke="#FFFFFF"
      strokeWidth="8"
      strokeLinecap="round"
    />
    <line x1="64" y1="89" x2="64" y2="104" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" />
    <line x1="46" y1="104" x2="82" y2="104" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" />
    {/* Rupee Symbol inside Mic */}
    <path
      d="M54 35H74M54 44H74M54 35C63 35 68 39 68 44C68 50 62 54 54 54L70 68"
      stroke={rupeeColor}
      strokeWidth="5.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Sonic Lumina brand mark: luminous emerald-cyan radial orb badge
 * with crisp white microphone + emerald ₹ Rupee symbol.
 */
export const BoloKhataLogo: React.FC<LogoProps> = ({ size = 32, className = '' }) => {
  const gradId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      role="img"
      aria-label="BoloKhata Logo"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <radialGradient id={gradId} cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#00F5A0" />
          <stop offset="52%" stopColor="#059669" />
          <stop offset="100%" stopColor="#047857" />
        </radialGradient>
      </defs>
      <circle cx="64" cy="64" r="62" fill={`url(#${gradId})`} />
      <circle
        cx="64"
        cy="64"
        r="59"
        stroke="#FFFFFF"
        strokeOpacity="0.28"
        strokeWidth="2.5"
      />
      <rect x="46" y="22" width="36" height="54" rx="18" fill="#FFFFFF" />
      <path
        d="M33 60C33 77.1208 46.8792 91 64 91C81.1208 91 95 77.1208 95 60"
        stroke="#FFFFFF"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <line x1="64" y1="91" x2="64" y2="106" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" />
      <line x1="46" y1="106" x2="82" y2="106" stroke="#FFFFFF" strokeWidth="8" strokeLinecap="round" />
      <path
        d="M54 37H74M54 46H74M54 37C63 37 68 41 68 46C68 52 62 56 54 56L70 70"
        stroke="#047857"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
