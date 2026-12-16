// Pure Mana rules — no DB, no imports. Unit-tested directly.
export const MANA_RANKS = [
  { name: 'Newbie', at: 0, label: 'Start' },
  { name: 'Side Character', at: 1000, label: 'M 1,000' },
  { name: 'Casual Watcher', at: 20000, label: 'M 20,000' },
  { name: 'Seasonal Viewer', at: 50000, label: 'M 50,000' },
  { name: 'Certified Weeb', at: 100000, label: 'M 100,000' },
  { name: 'Ascended Weeb', at: 500000, label: 'M 500,000' },
];

export const MANA_RULES = {
  watchPer10Min: 2,          // +2 Mana per full 10 minutes actually watched
  watchEpisodeDailyCap: 10,  // max +10 per episode per day
  comment: 5,                // +5 per comment
  commentDailyCap: 25,       // max +25 from comments per day
  dailyLogin: 20,            // +20 once per day
  streakBonusPerDay: 5,      // +5 per extra consecutive day
  streakBonusCap: 50,        // streak bonus capped at +50
};

// Asia/Dhaka is UTC+6 year-round (no DST), so a fixed shift is exact.
export function dhakaDayKey(date = new Date()) {
  return new Date(date.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
export function prevDayKey(dayKey) {
  const d = new Date(`${dayKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function manaOf(user) {
  const v = Number(user?.mana ?? user?.totalMana ?? 0);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

export function rankFor(mana) {
  const m = Math.max(0, Math.floor(Number(mana) || 0));
  let idx = 0;
  MANA_RANKS.forEach((r, i) => { if (m >= r.at) idx = i; });
  const current = MANA_RANKS[idx];
  const next = MANA_RANKS[idx + 1] || null;
  const progress = next
    ? Math.min(100, Math.max(0, ((m - current.at) / (next.at - current.at)) * 100))
    : 100;
  return { mana: m, current, next, progress, toNext: next ? next.at - m : 0 };
}

export function publicMana(user) {
  const r = rankFor(manaOf(user));
  return {
    mana: r.mana,
    totalMana: r.mana,
    rank: r.current.name,
    nextRank: r.next?.name || null,
    nextRankAt: r.next?.at ?? null,
    rankProgress: Number(r.progress.toFixed(2)),
    manaToNext: r.toNext,
    manaStreakDays: Math.max(0, Math.floor(Number(user?.manaStreakDays) || 0)),
  };
}

// Which 10-minute buckets did this progress save genuinely cross?
// Anti-seek: only a plausible forward advance on the SAME episode counts —
// the position may not jump further than the real time since the previous
// save (+90s grace for buffering/clock skew, hard cap 30 min per save).
// Seeking to the end, replaying the same save, or a first-ever save at a
// high timestamp earns nothing; normal watching crosses one bucket per
// 10 minutes and each bucket can be awarded once per episode per day.
export function watchBucketsCrossed({ prev, episode, currentTime, now = Date.now() }) {
  if (!prev || Number(prev.episode) !== Number(episode)) return [];
  const prevTime = Number(prev.currentTime);
  const curTime = Number(currentTime);
  if (!Number.isFinite(prevTime) || !Number.isFinite(curTime)) return [];
  const delta = curTime - prevTime;
  if (delta <= 0) return [];
  const prevAt = prev.updatedAt ? new Date(prev.updatedAt).getTime() : NaN;
  const elapsed = Number.isFinite(prevAt) ? (now - prevAt) / 1000 : 0;
  if (delta > Math.min(elapsed + 90, 1800)) return [];
  const from = Math.floor(prevTime / 600);
  const to = Math.floor(curTime / 600);
  const buckets = [];
  for (let b = from + 1; b <= to; b++) buckets.push(b);
  return buckets;
}

export function streakFor(lastLoginDay, today, prevStreak = 0) {
  if (lastLoginDay === today) return Math.max(1, Math.floor(Number(prevStreak) || 1));
  if (lastLoginDay === prevDayKey(today)) return Math.max(1, Math.floor(Number(prevStreak) || 0) + 1);
  return 1;
}
export function dailyAmount(streakDays) {
  const bonus = Math.min(
    MANA_RULES.streakBonusCap,
    Math.max(0, Math.floor(Number(streakDays) || 1) - 1) * MANA_RULES.streakBonusPerDay,
  );
  return MANA_RULES.dailyLogin + bonus;
}

