// src/client/components/layout/BoloKhataLogo.tsx
import React from 'react';

interface EmblemProps {
  size?: number;
  className?: string;
}

/**
 * Circular ring + microphone mark extracted directly from the BoloKhata favicon.
 * Used inside circular voice mic orbs and badges.
 */
export const BoloKhataMicEmblem: React.FC<EmblemProps> = ({ size = 48, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <circle cx="32" cy="32" r="22" stroke="currentColor" strokeWidth="4.2" />
    <rect x="26.5" y="17.5" width="11" height="17.5" rx="5.5" fill="currentColor" />
    <path
      d="M20.5 31C20.5 37.3513 25.6487 42.5 32 42.5C38.3513 42.5 43.5 37.3513 43.5 31"
      stroke="currentColor"
      strokeWidth="3.8"
      strokeLinecap="round"
    />
    <line x1="32" y1="42.5" x2="32" y2="47.5" stroke="currentColor" strokeWidth="3.8" strokeLinecap="round" />
    <line x1="25" y1="47.5" x2="39" y2="47.5" stroke="currentColor" strokeWidth="3.8" strokeLinecap="round" />
  </svg>
);

/**
 * Full rounded-square BoloKhata product logo matching favicon.ico / icon-192.png.
 */
export const BoloKhataLogo: React.FC<EmblemProps> = ({ size = 32, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    role="img"
    aria-label="BoloKhata Logo"
    className={`shrink-0 ${className}`}
  >
    <rect width="64" height="64" rx="14" fill="#0A5C36" />
    <circle cx="32" cy="32" r="20.5" stroke="#F6F4EE" strokeWidth="4" />
    <rect x="26.5" y="18" width="11" height="17.5" rx="5.5" fill="#F6F4EE" />
    <path
      d="M21 31C21 37.0751 25.9249 42 32 42C38.0751 42 43 37.0751 43 31"
      stroke="#F6F4EE"
      strokeWidth="3.6"
      strokeLinecap="round"
    />
    <line x1="32" y1="42" x2="32" y2="47" stroke="#F6F4EE" strokeWidth="3.6" strokeLinecap="round" />
    <line x1="25.5" y1="47" x2="38.5" y2="47" stroke="#F6F4EE" strokeWidth="3.6" strokeLinecap="round" />
  </svg>
);
