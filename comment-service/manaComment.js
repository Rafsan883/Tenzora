// Realtime (episode) comment Mana — wired into comment-service, writing to
// the same MongoDB `manaevents` ledger and `users.mana` via atomic $inc.
let indexEnsured = false;

export async function awardRealtimeCommentMana(db, userId, commentId) {
  if (!db || !userId || !commentId) return { awarded: 0 };
  if (!indexEnsured) {
    indexEnsured = true;
    await db.collection('manaevents').createIndex({ key: 1 }, { unique: true }).catch(() => {});
    await db.collection('manaevents').createIndex({ user: 1, day: 1, reason: 1 }).catch(() => {});
  }
  const day = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10); // Asia/Dhaka
  const uid = typeof userId === 'string' && /^[a-f\d]{24}$/i.test(userId)
    ? new (await import('mongodb')).ObjectId(userId)
    : userId;
  const agg = await db.collection('manaevents').aggregate([
    { $match: { user: uid, day, reason: 'comment' } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]).toArray();
  const amount = Math.max(0, Math.min(5, 25 - (agg[0]?.total || 0)));
  if (amount <= 0) return { awarded: 0, capped: true };
  try {
    await db.collection('manaevents').insertOne({
      user: uid,
      key: `comment:${uid}:${commentId}`,
      reason: 'comment',
      amount,
      day,
      commentId: String(commentId),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  } catch (err) {
    if (err?.code === 11000) return { awarded: 0, duplicate: true };
    throw err;
  }
  const res = await db.collection('users').updateOne({ _id: uid }, { $inc: { mana: amount } });
  if (!res.matchedCount) {
    await db.collection('manaevents').deleteOne({ key: `comment:${uid}:${commentId}` });
    return { awarded: 0 };
  }
  return { awarded: amount };
}
