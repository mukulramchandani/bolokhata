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
 * Shared Rupee-Mic vector glyph on the canonical 128x128 BoloKhata brand grid
 * so standalone emblems, the bottom Voice Dock button, and circular logos stay
 * identical in geometry and proportions.
 */
const RupeeMicPaths: React.FC<{ rupeeColor: string }> = ({ rupeeColor }) => (
  <>
    {/* Sleek Microphone Capsule */}
    <rect x="48" y="26" width="32" height="50" rx="16" fill="#FFFFFF" />
    {/* Tight U-Cradle + Vertical Stem + Compact Base */}
    <path
      d="M40 51V58A24 24 0 0 0 88 58V51"
      stroke="#FFFFFF"
      strokeWidth="6"
      strokeLinecap="round"
    />
    <line x1="64" y1="82" x2="64" y2="98" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
    <line x1="51" y1="98" x2="77" y2="98" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
    {/* Crisp Geometric ₹ Rupee Symbol inside Mic */}
    <g fill={rupeeColor}>
      <path d="M55 37H73L71.2 40.3H55Z" />
      <path d="M55 43.8H73L71.2 47.1H55Z" />
      <path d="M59.6 37C65.8 37 68.8 40.5 68.8 45.4C68.8 50.6 65.3 53.7 59.5 54.2L70.2 66H65.4L55 54.4V51.4H57.5C62.7 51.4 65.1 49.0 65.1 45.4C65.1 42.2 63.2 40.3 58.9 40.3Z" />
    </g>
  </>
);

/**
 * Iconic white Microphone + ₹ Rupee cutout mark matching BoloKhataLogo.
 * Used directly inside circular voice mic orbs and action triggers.
 */
export const BoloKhataMicEmblem: React.FC<MicEmblemProps> = ({
  size = 44,
  className = '',
  rupeeColor = '#00A870',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="20 19.5 88 88"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <RupeeMicPaths rupeeColor={rupeeColor} />
  </svg>
);

/**
 * Sonic Lumina brand mark: luminous mint-emerald orb badge
 * with sleek white microphone + crisp geometric ₹ Rupee symbol.
 */
export const BoloKhataLogo: React.FC<LogoProps> = ({ size = 32, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `bk-emerald-grad-${uid}`;
  const sheenId = `bk-emerald-sheen-${uid}`;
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
        <linearGradient id={gradId} x1="18" y1="14" x2="110" y2="114" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00F5A0" />
          <stop offset="52%" stopColor="#00D488" />
          <stop offset="100%" stopColor="#009966" />
        </linearGradient>
        <radialGradient id={sheenId} cx="32%" cy="24%" r="65%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="64" cy="64" r="62" fill={`url(#${gradId})`} />
      <circle cx="64" cy="64" r="62" fill={`url(#${sheenId})`} />
      <circle
        cx="64"
        cy="64"
        r="60"
        stroke="#FFFFFF"
        strokeOpacity="0.28"
        strokeWidth="2"
      />
      <RupeeMicPaths rupeeColor="#00A870" />
    </svg>
  );
};
