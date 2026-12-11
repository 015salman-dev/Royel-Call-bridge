export interface BotProfile {
  id: string;
  name: string;
  avatar: string;
  level: number;
  winRate: string;
  isBot: true;
  minDelayMs: number;
  maxDelayMs: number;
}

export const BOT_PROFILES: readonly BotProfile[] = [
  {
    id: 'bot_101',
    name: 'Rafiul Islam',
    avatar: '/avatars/user_12.png',
    level: 14,
    winRate: '54%',
    isBot: true,
    minDelayMs: 600,
    maxDelayMs: 1800,
  },
  {
    id: 'bot_102',
    name: 'Nadia Rahman',
    avatar: '/avatars/user_27.png',
    level: 9,
    winRate: '48%',
    isBot: true,
    minDelayMs: 700,
    maxDelayMs: 2000,
  },
  {
    id: 'bot_103',
    name: 'Tanvir Ahmed',
    avatar: '/avatars/user_18.png',
    level: 11,
    winRate: '51%',
    isBot: true,
    minDelayMs: 650,
    maxDelayMs: 1900,
  },
  {
    id: 'bot_104',
    name: 'Farhana Akter',
    avatar: '/avatars/user_34.png',
    level: 16,
    winRate: '57%',
    isBot: true,
    minDelayMs: 580,
    maxDelayMs: 1750,
  },
];

const PROFILE_BY_ID = new Map<string, BotProfile>(
  BOT_PROFILES.map((profile) => [profile.id, profile])
);

export function getBotProfileById(id?: string | null): BotProfile | undefined {
  if (!id) return undefined;
  return PROFILE_BY_ID.get(id);
}

export function pickBotProfiles(
  count: number,
  rng: () => number = Math.random
): BotProfile[] {
  const pool = [...BOT_PROFILES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked: BotProfile[] = [];
  for (let i = 0; i < count; i++) {
    picked.push(pool[i % pool.length]);
  }
  return picked;
}

export function getBotThinkDelayMs(
  idOrProfile?: string | BotProfile | null,
  rng: () => number = Math.random
): number {
  const profile =
    typeof idOrProfile === 'string'
      ? getBotProfileById(idOrProfile)
      : idOrProfile ?? undefined;

  const minDelay = profile?.minDelayMs ?? 600;
  const maxDelay = profile?.maxDelayMs ?? 1800;
  const low = Math.min(minDelay, maxDelay);
  const high = Math.max(minDelay, maxDelay);
  return Math.round(low + rng() * (high - low));
}

export function getRandomDelay(
  minSeconds: number,
  maxSeconds: number,
  rng: () => number = Math.random
): number {
  const min = Math.ceil(Math.min(minSeconds, maxSeconds));
  const max = Math.floor(Math.max(minSeconds, maxSeconds));
  return Math.floor(rng() * (max - min + 1) + min) * 1000;
}
