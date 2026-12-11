import { type SeatIndex } from './types.ts';

export const CHAT_MAX_LENGTH = 120;
export const QUICK_EMOJIS = ['👏', '😂', '😎', '🔥', '❤️', '🤔', '🃏'] as const;
export type QuickEmoji = (typeof QUICK_EMOJIS)[number];

const QUICK_EMOJI_SET = new Set<string>(QUICK_EMOJIS);

export interface TableChatMessage {
  id: string;
  seat: SeatIndex | null;
  senderName: string;
  text: string;
  emoji?: string;
  timestamp: number;
  system?: boolean;
}

export interface RateLimitEntry {
  timestamps: number[];
  lastText: string;
  duplicateCount: number;
  lastDuplicateAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
  reason?: string;
}

export const RATE_LIMIT_MIN_GAP_MS = 700;
export const RATE_LIMIT_WINDOW_MS = 6000;
export const RATE_LIMIT_MAX_IN_WINDOW = 5;
export const RATE_LIMIT_DUP_WINDOW_MS = 8000;
export const RATE_LIMIT_MAX_DUPLICATES = 2;

export function isQuickEmoji(value: string): value is QuickEmoji {
  return QUICK_EMOJI_SET.has(value);
}

export function sanitizeChatMessage(rawText: string, maxLen = CHAT_MAX_LENGTH): string {
  return rawText
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function formatChatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${mins}`;
}

export class ChatRateLimiter {
  private entries = new Map<string, RateLimitEntry>();

  public checkAndRecord(
    senderKey: string,
    normalizedContent: string,
    now = Date.now()
  ): RateLimitResult {
    const entry: RateLimitEntry = this.entries.get(senderKey) ?? {
      timestamps: [],
      lastText: '',
      duplicateCount: 0,
      lastDuplicateAt: 0,
    };

    // Prune timestamps outside the sliding window
    entry.timestamps = entry.timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);

    const lastTs = entry.timestamps[entry.timestamps.length - 1];
    if (lastTs !== undefined && now - lastTs < RATE_LIMIT_MIN_GAP_MS) {
      return {
        allowed: false,
        retryAfterMs: RATE_LIMIT_MIN_GAP_MS - (now - lastTs),
        reason: 'Please wait a moment before sending again.',
      };
    }

    if (entry.timestamps.length >= RATE_LIMIT_MAX_IN_WINDOW) {
      const oldest = entry.timestamps[0];
      return {
        allowed: false,
        retryAfterMs: Math.max(200, RATE_LIMIT_WINDOW_MS - (now - oldest)),
        reason: 'Chat rate limit reached. Slow down for a few seconds.',
      };
    }

    if (
      normalizedContent &&
      normalizedContent === entry.lastText &&
      now - entry.lastDuplicateAt < RATE_LIMIT_DUP_WINDOW_MS
    ) {
      if (entry.duplicateCount >= RATE_LIMIT_MAX_DUPLICATES) {
        return {
          allowed: false,
          retryAfterMs: Math.max(500, RATE_LIMIT_DUP_WINDOW_MS - (now - entry.lastDuplicateAt)),
          reason: 'Please avoid repeating the same message.',
        };
      }
      entry.duplicateCount += 1;
    } else {
      entry.lastText = normalizedContent;
      entry.duplicateCount = 1;
      entry.lastDuplicateAt = now;
    }

    entry.timestamps.push(now);
    this.entries.set(senderKey, entry);
    return { allowed: true, retryAfterMs: 0 };
  }

  public clear(senderKey: string): void {
    this.entries.delete(senderKey);
  }
}

export interface SeatReactionItem {
  id: string;
  text: string;
  emoji?: string;
}

export const SEAT_REACTION_DURATION_MS = 2800;
export const MAX_SEAT_REACTIONS = 2;

export const BOT_TABLE_QUIPS = [
  'Nice play!',
  'Good luck!',
  'Well bid!',
  'Watch those spades!',
  'Haha!',
] as const;

export function pushSeatReaction(
  existing: SeatReactionItem[] | undefined,
  next: SeatReactionItem,
  maxItems = MAX_SEAT_REACTIONS
): SeatReactionItem[] {
  const list = existing ?? [];
  const last = list[list.length - 1];
  if (last && last.text === next.text && last.emoji === next.emoji) {
    return [...list.slice(0, -1), next].slice(-maxItems);
  }
  return [...list, next].slice(-maxItems);
}

export function removeSeatReaction(
  existing: SeatReactionItem[] | undefined,
  id: string
): SeatReactionItem[] | undefined {
  if (!existing || existing.length === 0) return undefined;
  const filtered = existing.filter((item) => item.id !== id);
  return filtered.length > 0 ? filtered : undefined;
}

