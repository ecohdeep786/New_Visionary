// Shared by the authenticated development relay and the hosted student API.
// One provider attempt consumes one slot, even if a connection is interrupted.
export const replyLimits = {
  free: { daily: 20, minute: 2, maxTokens: 512, maxChars: 600 },
  paid: { daily: 100, minute: 6, maxTokens: 1024, maxChars: 1600 },
} as const;

export function replyWindow(now: number) {
  const minute = Math.floor(now / 60000);
  const day = Math.floor(minute / 1440) * 1440;
  return { minute, day, expiresAt: (day + 1440) * 60000 };
}

export function nextReply(now: number, tier: keyof typeof replyLimits,
  previous?: { count?: number; minute?: number; recent?: number }) {
  const { minute, expiresAt } = replyWindow(now);
  const policy = replyLimits[tier];
  if (previous && ![previous.count, previous.minute, previous.recent].every(
    value => Number.isSafeInteger(value) && Number(value) >= 0)) throw Error('Invalid reply counter');
  const count = previous?.count ?? 0;
  const recent = previous?.minute === minute ? previous.recent ?? 0 : 0;
  if (count >= policy.daily || recent >= policy.minute) {
    const daily = count >= policy.daily;
    const reset = daily ? expiresAt : (minute + 1) * 60000;
    return { allowed: false as const, period: daily ? 'daily' : 'minute',
      retryAfter: Math.ceil((reset - now) / 1000) };
  }
  return { allowed: true as const, counter: { count: count + 1, minute, recent: recent + 1 } };
}
