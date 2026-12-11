import React from 'react';
import { SUIT_SYMBOL, formatRank } from '../game/engine';
import { type Card, type Suit } from '../game/types';

function isRedSuit(suit: Suit): boolean {
  return suit === 'hearts' || suit === 'diamonds';
}

export function SuitIcon({
  suit,
  className = 'w-4 h-4',
}: {
  suit: Suit;
  className?: string;
}) {
  const color = isRedSuit(suit) ? 'text-[#c62828]' : 'text-[#161a1f]';
  switch (suit) {
    case 'spades':
      return (
        <svg viewBox="0 0 24 24" className={`${color} ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M12 2C9 7 4 10 4 14.5C4 17.5 6.4 19.5 9.1 19.5C10.5 19.5 11.4 18.8 12 18C12.6 18.8 13.5 19.5 14.9 19.5C17.6 19.5 20 17.5 20 14.5C20 10 15 7 12 2ZM10.9 18.5C10.6 20.1 9.8 21.3 8.5 22H15.5C14.2 21.3 13.4 20.1 13.1 18.5H10.9Z" />
        </svg>
      );
    case 'hearts':
      return (
        <svg viewBox="0 0 24 24" className={`${color} ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M12 21.35L10.55 20.03C5.4 15.36 2 12.28 2 8.5C2 5.42 4.42 3 7.5 3C9.24 3 10.91 3.81 12 5.09C13.09 3.81 14.76 3 16.5 3C19.58 3 22 5.42 22 8.5C22 12.28 18.6 15.36 13.45 20.04L12 21.35Z" />
        </svg>
      );
    case 'diamonds':
      return (
        <svg viewBox="0 0 24 24" className={`${color} ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M12 2L20 12L12 22L4 12L12 2Z" />
        </svg>
      );
    case 'clubs':
      return (
        <svg viewBox="0 0 24 24" className={`${color} ${className}`} fill="currentColor" aria-hidden="true">
          <path d="M12 2.5C9.5 2.5 7.5 4.5 7.5 7C7.5 8.1 7.9 9.1 8.6 9.9C8 9.6 7.3 9.5 6.5 9.5C4 9.5 2 11.5 2 14C2 16.5 4 18.5 6.5 18.5C8.3 18.5 9.8 17.5 10.6 16C10.3 18.2 9.6 20.2 8.3 21.5H15.7C14.4 20.2 13.7 18.2 13.4 16C14.2 17.5 15.7 18.5 17.5 18.5C20 18.5 22 16.5 22 14C22 11.5 20 9.5 17.5 9.5C16.7 9.5 16 9.6 15.4 9.9C16.1 9.1 16.5 8.1 16.5 7C16.5 4.5 14.5 2.5 12 2.5Z" />
        </svg>
      );
  }
}

interface PlayingCardProps {
  card: Card;
  playable?: boolean;
  dimmed?: boolean;
  hinted?: boolean;
  selected?: boolean;
  size?: 'sm' | 'md' | 'lg';
  onClick?: () => void;
  className?: string;
}

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  playable = false,
  dimmed = false,
  hinted = false,
  selected = false,
  size = 'lg',
  onClick,
  className = '',
}) => {
  const rankText = formatRank(card.rank);
  const red = isRedSuit(card.suit);
  const isCourt = card.rank >= 11;

  const sizeClasses =
    size === 'sm'
      ? 'w-11 h-[64px] sm:w-14 sm:h-20 rounded-lg p-1'
      : size === 'md'
        ? 'w-12 h-[72px] sm:w-[68px] sm:h-[96px] rounded-lg p-1 sm:p-1.5'
        : 'w-[46px] h-[72px] sm:w-[74px] sm:h-[108px] md:w-[82px] md:h-[118px] rounded-lg sm:rounded-xl p-1 sm:p-2';

  const interactiveClasses = playable
    ? 'cursor-pointer hover:-translate-y-3 focus-visible:-translate-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 active:translate-y-0 shadow-[0_6px_16px_rgba(0,0,0,0.45)] hover:shadow-[0_12px_24px_rgba(245,158,11,0.32)]'
    : dimmed
      ? 'opacity-45 cursor-not-allowed shadow-md'
      : 'shadow-[0_6px_16px_rgba(0,0,0,0.4)]';

  const borderClasses = hinted
    ? 'border-2 border-amber-400 ring-2 ring-amber-400/50 -translate-y-3'
    : selected
      ? 'border-2 border-emerald-500 -translate-y-2'
      : playable
        ? 'border border-[#d8d0be] hover:border-amber-400'
        : 'border border-[#d5cdba]';

  const Component = onClick ? 'button' : 'div';

  return (
    <Component
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={onClick ? !playable : undefined}
      aria-label={`${rankText} of ${card.suit}${playable ? ', playable' : dimmed ? ', cannot play' : ''}`}
      className={`relative select-none bg-[#fbf8f0] transition-transform duration-150 ease-out flex flex-col justify-between text-left ${sizeClasses} ${interactiveClasses} ${borderClasses} ${className}`}
    >
      {/* Top-left corner rank + suit */}
      <div className="flex flex-col items-center leading-none w-fit">
        <span
          className={`font-bold tracking-tight tabular-nums ${
            size === 'sm' ? 'text-xs' : size === 'md' ? 'text-sm' : 'text-sm sm:text-base md:text-lg'
          } ${red ? 'text-[#c62828]' : 'text-[#161a1f]'}`}
        >
          {rankText}
        </span>
        <SuitIcon
          suit={card.suit}
          className={size === 'sm' ? 'w-2.5 h-2.5 mt-0.5' : 'w-3 h-3 sm:w-3.5 sm:h-3.5 mt-0.5'}
        />
      </div>

      {/* Center pip or court emblem */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        {isCourt ? (
          <div
            className={`flex flex-col items-center justify-center rounded-md border ${
              red ? 'border-[#c62828]/25 bg-[#c62828]/[0.04]' : 'border-[#161a1f]/20 bg-[#161a1f]/[0.03]'
            } ${size === 'sm' ? 'w-6 h-8' : size === 'md' ? 'w-8 h-10' : 'w-9 h-12 sm:w-10 sm:h-14'}`}
          >
            <span
              className={`font-display font-bold leading-none ${
                size === 'sm' ? 'text-xs' : 'text-base sm:text-xl'
              } ${red ? 'text-[#c62828]' : 'text-[#161a1f]'}`}
            >
              {rankText}
            </span>
            <SuitIcon
              suit={card.suit}
              className={size === 'sm' ? 'w-2.5 h-2.5 mt-0.5' : 'w-3.5 h-3.5 mt-0.5'}
            />
          </div>
        ) : (
          <SuitIcon
            suit={card.suit}
            className={
              size === 'sm'
                ? 'w-5 h-5 opacity-90'
                : size === 'md'
                  ? 'w-6 h-6 opacity-90'
                  : 'w-7 h-7 sm:w-9 sm:h-9 opacity-90'
            }
          />
        )}
      </div>

      {/* Bottom-right corner rank + suit */}
      <div className="flex flex-col items-center leading-none w-fit self-end rotate-180">
        <span
          className={`font-bold tracking-tight tabular-nums ${
            size === 'sm' ? 'text-xs' : size === 'md' ? 'text-sm' : 'text-sm sm:text-base md:text-lg'
          } ${red ? 'text-[#c62828]' : 'text-[#161a1f]'}`}
        >
          {rankText}
        </span>
        <SuitIcon
          suit={card.suit}
          className={size === 'sm' ? 'w-2.5 h-2.5 mt-0.5' : 'w-3 h-3 sm:w-3.5 sm:h-3.5 mt-0.5'}
        />
      </div>

      {hinted && (
        <span className="sr-only">Suggested move ({rankText}{SUIT_SYMBOL[card.suit]})</span>
      )}
    </Component>
  );
};

export const CardBack: React.FC<{
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}> = ({ size = 'sm', className = '' }) => {
  const dim =
    size === 'xs'
      ? 'w-5 h-8 rounded-[4px]'
      : size === 'sm'
        ? 'w-8 h-12 sm:w-10 sm:h-14 rounded-md'
        : 'w-12 h-[68px] rounded-lg';

  return (
    <div
      className={`${dim} bg-[#f8f5ec] p-[2px] border border-[#d6ceb9] shadow-md overflow-hidden select-none ${className}`}
      aria-hidden="true"
    >
      <div className="w-full h-full rounded-[3px] bg-[#0b3d25] border border-[#d4af37]/70 flex items-center justify-center relative overflow-hidden">
        <svg viewBox="0 0 40 56" className="w-full h-full opacity-85" fill="none">
          <rect x="3" y="3" width="34" height="50" rx="2" stroke="#d4af37" strokeWidth="1" strokeOpacity="0.65" />
          <path d="M20 9L32 28L20 47L8 28Z" stroke="#d4af37" strokeWidth="1" strokeOpacity="0.75" />
          <circle cx="20" cy="28" r="4" fill="#d4af37" fillOpacity="0.6" />
        </svg>
      </div>
    </div>
  );
};
