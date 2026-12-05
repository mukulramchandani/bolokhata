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
 * Iconic white Microphone + Rupee (₹) cutout mark from the original BoloKhata logo.
 * Used directly inside the circular voice mic button and voice action triggers.
 */
export const BoloKhataMicEmblem: React.FC<MicEmblemProps> = ({
  size = 44,
  className = '',
  rupeeColor = '#EA580C',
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
 * Original BoloKhata pre-rebuild brand mark: saffron-orange rounded square badge
 * with white microphone + orange ₹ Rupee symbol.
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
        <linearGradient id={gradId} x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F97316" />
          <stop offset="100%" stopColor="#C2410C" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="30" fill={`url(#${gradId})`} />
      <rect
        x="6"
        y="6"
        width="116"
        height="116"
        rx="25"
        stroke="#FED7AA"
        strokeOpacity="0.45"
        strokeWidth="2"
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
        stroke="#EA580C"
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
