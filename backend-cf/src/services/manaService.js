import User from '../models/User.js';
import ManaEvent from '../models/ManaEvent.js';
import {
  MANA_RANKS, MANA_RULES, dhakaDayKey, manaOf, rankFor, publicMana,
  watchBucketsCrossed, streakFor, dailyAmount,
} from './manaRules.js';

export {
  MANA_RANKS, MANA_RULES, dhakaDayKey, manaOf, rankFor, publicMana,
  watchBucketsCrossed, streakFor, dailyAmount,
};

// TenZora Mana — SERVER-SIDE, account-stored.
// Balance: `users.mana` in MongoDB, changed ONLY by atomic $inc.
// Ledger:  `manaevents` collection, unique key per award (idempotency).
// Nothing is stored on the device; login on any device reads the same total.
// Legacy-safe: accounts created before Mana have no `mana` field -> read as 0,
// first $inc creates it. Mana never decreases; no field/account is ever deleted.

// Core award: insert ledger row first (unique key = duplicate guard), then
// atomic $inc on the account. If the $inc cannot land, the ledger row is
// removed so the award can be retried later instead of being lost forever.
export async function awardMana({ userId, key, reason, amount, day, animeId, episode, bucket, commentId }) {
  const amt = Math.floor(Number(amount) || 0);
  if (!userId || !key || amt <= 0) return { awarded: 0, duplicate: false };
  let event;
  try {
    event = await ManaEvent.create({
      user: userId, key, reason, amount: amt, day: day || dhakaDayKey(),
      animeId: animeId ? String(animeId) : undefined,
      episode: episode !== undefined ? Number(episode) : undefined,
      bucket: bucket !== undefined ? Number(bucket) : undefined,
      commentId: commentId ? String(commentId) : undefined,
    });
  } catch (err) {
    if (err?.code === 11000) return { awarded: 0, duplicate: true }; // already awarded
    throw err;
  }
  try {
    const res = await User.updateOne({ _id: userId }, { $inc: { mana: amt } });
    if (!res.matchedCount) {
      await ManaEvent.deleteOne({ _id: event._id });
      return { awarded: 0, duplicate: false };
    }
  } catch (err) {
    await ManaEvent.deleteOne({ _id: event._id }).catch(() => {});
    throw err;
  }
  return { awarded: amt, duplicate: false };
}

export async function awardWatchMana({ userId, animeId, episode, prev, currentTime, now = Date.now() }) {
  const buckets = watchBucketsCrossed({ prev, episode, currentTime, now });
  if (!buckets.length) return { awarded: 0 };
  const day = dhakaDayKey(new Date(now));
  const already = await ManaEvent.countDocuments({
    user: userId, day, reason: 'watch', animeId: String(animeId), episode: Number(episode),
  });
  const maxBuckets = Math.floor(MANA_RULES.watchEpisodeDailyCap / MANA_RULES.watchPer10Min);
  let awarded = 0;
  for (const bucket of buckets) {
    if (already + awarded / MANA_RULES.watchPer10Min >= maxBuckets) break;
    const r = await awardMana({
      userId, reason: 'watch', amount: MANA_RULES.watchPer10Min, day,
      animeId, episode, bucket,
      key: `watch:${userId}:${animeId}:${episode}:${day}:${bucket}`,
    });
    awarded += r.awarded;
  }
  return { awarded };
}

export async function awardCommentMana({ userId, commentId, now = new Date() }) {
  if (!userId || !commentId) return { awarded: 0 };
  const day = dhakaDayKey(now);
  const agg = await ManaEvent.aggregate([
    { $match: { user: userId, day, reason: 'comment' } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  const already = agg[0]?.total || 0;
  const amount = Math.max(0, Math.min(MANA_RULES.comment, MANA_RULES.commentDailyCap - already));
  if (amount <= 0) return { awarded: 0, capped: true };
  return awardMana({
    userId, reason: 'comment', amount, day, commentId,
    key: `comment:${userId}:${commentId}`,
  });
}

// Daily login + streak. Safe to call on every login AND from the frontend
// claim endpoint: the unique login key makes it once per Dhaka day per
// account, whichever device asks first.
export async function claimDailyMana(userId, now = new Date()) {
  const user = await User.findById(userId).select('mana manaStreakDays manaLastLoginDay');
  if (!user) return { awarded: 0, ...publicMana(null) };
  const today = dhakaDayKey(now);
  if (user.manaLastLoginDay === today) {
    return { awarded: 0, alreadyClaimed: true, ...publicMana(user) };
  }
  const streak = streakFor(user.manaLastLoginDay, today, user.manaStreakDays);
  const amount = dailyAmount(streak);
  const r = await awardMana({
    userId, reason: 'daily-login', amount, day: today,
    key: `login:${userId}:${today}`,
  });
  if (r.awarded > 0 || r.duplicate) {
    await User.updateOne(
      { _id: userId },
      { $set: { manaStreakDays: streak, manaLastLoginDay: today } },
    );
  }
  const fresh = await User.findById(userId).select('mana manaStreakDays manaLastLoginDay');
  return { awarded: r.awarded, alreadyClaimed: r.awarded === 0, ...publicMana(fresh) };
}

export async function getManaSummary(userId, now = new Date()) {
  const user = await User.findById(userId).select('mana manaStreakDays manaLastLoginDay');
  const day = dhakaDayKey(now);
  const agg = await ManaEvent.aggregate([
    { $match: { user: userId, day } },
    { $group: { _id: '$reason', total: { $sum: '$amount' } } },
  ]);
  const today = { watch: 0, comment: 0, 'daily-login': 0 };
  agg.forEach((row) => { today[row._id] = row.total; });
  return {
    ...publicMana(user),
    streakDays: Math.max(0, Math.floor(Number(user?.manaStreakDays) || 0)),
    lastLoginDay: user?.manaLastLoginDay || null,
    today,
    rules: MANA_RULES,
    ranks: MANA_RANKS,
  };
}
