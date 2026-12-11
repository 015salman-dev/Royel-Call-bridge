import React, { useEffect, useRef, useState } from 'react';
import { Minus, Plus, Volume1, Volume2, VolumeX } from 'lucide-react';
import { MAX_VOLUME, VOLUME_STEP } from '../utils/sound';

interface HeaderVolumeControlProps {
  muted: boolean;
  volume: number;
  onToggleMute: () => void;
  onSetVolume: (next: number) => void;
  onStepVolume: (delta: number) => void;
  variant?: 'title' | 'table';
}

export const HeaderVolumeControl: React.FC<HeaderVolumeControlProps> = ({
  muted,
  volume,
  onToggleMute,
  onSetVolume,
  onStepVolume,
  variant = 'table',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const effectiveVolume = muted ? 0 : volume;
  const percent = Math.round(effectiveVolume * 100);
  const isBoosted = !muted && volume > 1.0;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const muteLabel =
    variant === 'title'
      ? muted
        ? 'Unmute sound'
        : 'Mute sound'
      : muted
      ? 'Unmute sound effects'
      : 'Mute sound effects';

  const pillHeight = variant === 'title' ? 'h-9' : 'h-8 sm:h-9';
  const iconBtnSize = variant === 'title' ? 'w-8 h-9' : 'w-7 sm:w-8 h-8 sm:h-9';

  return (
    <div ref={containerRef} className="relative flex items-center">
      <div
        className={`${pillHeight} rounded-lg sm:rounded-xl bg-white/10 border ${
          isBoosted ? 'border-amber-400/40' : 'border-white/10'
        } flex items-center overflow-hidden`}
      >
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muteLabel}
          title={muted ? 'Unmute [M]' : 'Mute [M]'}
          className={`${iconBtnSize} hover:bg-white/10 text-white transition-colors flex items-center justify-center`}
        >
          {muted || volume <= 0 ? (
            <VolumeX className="w-4 h-4 text-rose-300" />
          ) : volume < 0.6 ? (
            <Volume1 className="w-4 h-4 text-amber-200" />
          ) : (
            <Volume2 className={`w-4 h-4 ${isBoosted ? 'text-amber-300' : 'text-emerald-100'}`} />
          )}
        </button>

        <span className="h-4 w-px bg-white/15" aria-hidden="true" />

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="Adjust sound volume"
          title="Audio Gain Boost [- / +]"
          data-volume-percent={percent}
          className={`h-full px-1.5 sm:px-2 text-[10px] sm:text-[11px] font-mono-tabular font-semibold ${
            isBoosted ? 'text-amber-300' : 'text-amber-200'
          } hover:bg-white/10 transition-colors flex items-center whitespace-nowrap`}
        >
          {percent}%
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Sound volume controls"
          className="absolute right-0 top-full mt-2 z-50 w-64 rounded-xl bg-[#072115] border border-amber-400/35 p-3 shadow-2xl text-[#f5f3ec]"
        >
          <div className="flex items-center justify-between text-xs mb-2.5">
            <span className="font-semibold text-amber-200">
              {isBoosted ? 'Sound Boost Active' : 'Sound Volume'}
            </span>
            <span className="font-mono-tabular font-bold text-emerald-200" data-testid="volume-readout">
              {percent}% ({effectiveVolume.toFixed(1)}x)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onStepVolume(-VOLUME_STEP)}
              disabled={effectiveVolume <= 0}
              aria-label="Decrease volume"
              className="w-8 h-8 rounded-lg bg-black/40 border border-white/15 hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <input
              type="range"
              min={0}
              max={MAX_VOLUME}
              step={0.1}
              value={effectiveVolume}
              onChange={(e) => onSetVolume(Number(e.target.value))}
              aria-label="Sound volume slider"
              className="flex-1 accent-amber-400 cursor-pointer h-1.5"
            />

            <button
              type="button"
              onClick={() => onStepVolume(VOLUME_STEP)}
              disabled={!muted && volume >= MAX_VOLUME}
              aria-label="Increase volume"
              className="w-8 h-8 rounded-lg bg-black/40 border border-white/15 hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1 mt-2.5 pt-2 border-t border-white/10 text-[11px]">
            <button
              type="button"
              onClick={() => onSetVolume(0.8)}
              className={`py-1 rounded-lg font-mono-tabular font-semibold transition-colors ${
                !muted && volume === 0.8
                  ? 'bg-emerald-500 text-[#051a10]'
                  : 'bg-white/10 hover:bg-white/15 text-emerald-100'
              }`}
            >
              80%
            </button>
            <button
              type="button"
              onClick={() => onSetVolume(1.0)}
              className={`py-1 rounded-lg font-mono-tabular font-semibold transition-colors ${
                !muted && volume === 1.0
                  ? 'bg-emerald-500 text-[#051a10]'
                  : 'bg-white/10 hover:bg-white/15 text-emerald-100'
              }`}
            >
              100%
            </button>
            <button
              type="button"
              onClick={() => onSetVolume(1.5)}
              className={`py-1 rounded-lg font-mono-tabular font-semibold transition-colors ${
                !muted && volume === 1.5
                  ? 'bg-amber-400 text-[#082015]'
                  : 'bg-amber-400/15 border border-amber-400/35 hover:bg-amber-400/25 text-amber-200'
              }`}
            >
              150%
            </button>
            <button
              type="button"
              onClick={() => onSetVolume(MAX_VOLUME)}
              className={`py-1 rounded-lg font-mono-tabular font-semibold transition-colors ${
                !muted && volume === MAX_VOLUME
                  ? 'bg-amber-400 text-[#082015]'
                  : 'bg-amber-400/15 border border-amber-400/35 hover:bg-amber-400/25 text-amber-200'
              }`}
            >
              300%
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const InlineVolumeControl: React.FC<{
  muted: boolean;
  volume: number;
  onToggleMute: () => void;
  onSetVolume: (next: number) => void;
  onStepVolume: (delta: number) => void;
}> = ({ muted, volume, onToggleMute, onSetVolume, onStepVolume }) => {
  const effectiveVolume = muted ? 0 : volume;
  const percent = Math.round(effectiveVolume * 100);
  const isBoosted = !muted && volume > 1.0;

  return (
    <div className="rounded-xl bg-black/30 border border-white/10 p-3 text-left space-y-2">
      <div className="flex items-center justify-between text-xs">
        <button
          type="button"
          onClick={onToggleMute}
          className="inline-flex items-center gap-1.5 font-medium text-emerald-100 hover:text-amber-200 transition-colors"
        >
          {muted || volume <= 0 ? (
            <VolumeX className="w-4 h-4 text-rose-300" />
          ) : (
            <Volume2 className="w-4 h-4 text-amber-300" />
          )}
          <span>
            {muted
              ? 'Sound Muted'
              : isBoosted
              ? 'Sound Boosted Gain'
              : 'Sound Effects Volume'}
          </span>
        </button>
        <span className="font-mono-tabular font-bold text-amber-200">
          {percent}% ({effectiveVolume.toFixed(1)}x)
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onStepVolume(-VOLUME_STEP)}
          disabled={effectiveVolume <= 0}
          aria-label="Decrease sound volume"
          className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <input
          type="range"
          min={0}
          max={MAX_VOLUME}
          step={0.1}
          value={effectiveVolume}
          onChange={(e) => onSetVolume(Number(e.target.value))}
          aria-label="Match sound volume"
          className="flex-1 accent-amber-400 cursor-pointer h-1.5"
        />

        <button
          type="button"
          onClick={() => onStepVolume(VOLUME_STEP)}
          disabled={!muted && volume >= MAX_VOLUME}
          aria-label="Increase sound volume"
          className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
