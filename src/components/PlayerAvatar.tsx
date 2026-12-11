import React from 'react';

interface PlayerAvatarProps {
  name: string;
  avatar?: string;
  size?: 'xs' | 'sm' | 'md';
}

const PALETTES = [
  'from-amber-400/90 to-amber-600/90 text-[#082015] border-amber-300/70',
  'from-emerald-400/90 to-teal-600/90 text-[#051a10] border-emerald-300/70',
  'from-sky-400/90 to-indigo-600/90 text-white border-sky-300/60',
  'from-rose-400/90 to-amber-500/90 text-white border-rose-300/60',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function hashSeed(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  name,
  avatar,
  size = 'sm',
}) => {
  const initials = getInitials(name);
  const palette = PALETTES[hashSeed(avatar || name) % PALETTES.length];
  const sizeClass =
    size === 'xs'
      ? 'w-5 h-5 text-[9px]'
      : size === 'md'
        ? 'w-9 h-9 text-xs'
        : 'w-6 h-6 sm:w-7 sm:h-7 text-[10px] sm:text-[11px]';

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full bg-gradient-to-br ${palette} border font-mono-tabular font-bold inline-flex items-center justify-center shrink-0 shadow-sm`}
    >
      {initials}
    </span>
  );
};
