import React, { useId } from 'react';
import { BrandType } from '../types';

interface BrandLogoProps {
  brand?: BrandType;
  customEmoji?: string;
  customGradient?: string;
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  brand = 'werkpay',
  customEmoji,
  customGradient,
  size = 40,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');

  if (customEmoji && customEmoji.trim().length > 0) {
    return (
      <div
        className={`rounded-xl flex items-center justify-center font-black shadow-lg shrink-0 select-none ${
          customGradient
            ? `bg-gradient-to-br ${customGradient} text-white`
            : 'bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-400 text-white'
        } ${className}`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.56) }}
        aria-hidden="true"
      >
        {customEmoji}
      </div>
    );
  }

  if (brand === 'koekploeg') {
    const bgId = `kp_bg_${uid}`;
    const goldId = `kp_gold_${uid}`;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 rounded-xl shadow-lg shadow-amber-500/20 ${className}`}
        role="img"
        aria-label="De Koekploeg logo"
      >
        <defs>
          <linearGradient id={bgId} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#78350F" />
            <stop offset="55%" stopColor="#451A03" />
            <stop offset="100%" stopColor="#1C0A00" />
          </linearGradient>
          <linearGradient id={goldId} x1="10" y1="8" x2="38" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="50%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#D97706" />
          </linearGradient>
        </defs>
        <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#${bgId})`} stroke="#F59E0B" strokeOpacity="0.45" strokeWidth="1.5" />
        {/* Crisp Stroopwafel / Cookie Octagon */}
        <circle cx="24" cy="24" r="14.5" fill={`url(#${goldId})`} />
        <circle cx="24" cy="24" r="11.5" stroke="#78350F" strokeWidth="1.4" strokeOpacity="0.55" />
        {/* Lattice lines */}
        <path d="M16 18L30 32M20 14L34 28M14 24L24 34" stroke="#78350F" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M32 18L18 32M28 14L14 28M34 24L24 34" stroke="#78350F" strokeWidth="1.8" strokeLinecap="round" />
        {/* Warm glaze highlight */}
        <path d="M16 14.5C18.8 11.8 23.2 10.8 27.5 11.6" stroke="#FFFBEB" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.85" />
      </svg>
    );
  }

  const bgId = `wd_bg_${uid}`;
  const goldId = `wd_gold_${uid}`;
  const waveId = `wd_wave_${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 rounded-xl shadow-lg shadow-blue-500/25 ${className}`}
      role="img"
      aria-label="Werkdonalds WerkPay logo"
    >
      <defs>
        <linearGradient id={bgId} x1="2" y1="2" x2="46" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="55%" stopColor="#0F172A" />
          <stop offset="100%" stopColor="#020617" />
        </linearGradient>
        <linearGradient id={goldId} x1="10" y1="11" x2="38" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
        <linearGradient id={waveId} x1="10" y1="33" x2="38" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#22D3EE" />
        </linearGradient>
      </defs>

      {/* Deep Slate & Royal Blue Squircle Frame */}
      <rect x="1" y="1" width="46" height="46" rx="12" fill={`url(#${bgId})`} stroke="#38BDF8" strokeOpacity="0.4" strokeWidth="1.5" />

      {/* Upper Bun / Crowned Golden 'W' Emblem */}
      <path
        d="M10.5 15.5L15.8 28.5C16.3 29.7 18 29.7 18.6 28.5L23.2 19.2C23.5 18.5 24.5 18.5 24.8 19.2L29.4 28.5C30 29.7 31.7 29.7 32.2 28.5L37.5 15.5"
        stroke={`url(#${goldId})`}
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Crisp Golden Flame / Crown Dot */}
      <circle cx="24" cy="11.5" r="2.2" fill="#FDE047" />

      {/* Sleek Cyan WerkPay Grill / Payment Arc */}
      <path
        d="M12.5 34.8C16.2 37.2 20.1 38 24 38C27.9 38 31.8 37.2 35.5 34.8"
        stroke={`url(#${waveId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
};
