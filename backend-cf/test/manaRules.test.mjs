import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dhakaDayKey, prevDayKey, manaOf, rankFor, publicMana,
  watchBucketsCrossed, streakFor, dailyAmount, MANA_RULES,
} from '../src/services/manaRules.js';

test('legacy account (no mana field) reads as 0 / Newbie, nothing breaks', () => {
  assert.equal(manaOf({}), 0);
  assert.equal(manaOf(null), 0);
  assert.equal(manaOf({ username: 'old-google', role: 'admin' }), 0);
  assert.equal(publicMana({}).rank, 'Newbie');
  assert.equal(publicMana({ mana: -50 }).mana, 0); // never negative
});

test('rank thresholds exact (approved preview)', () => {
  assert.equal(rankFor(0).current.name, 'Newbie');
  assert.equal(rankFor(999).current.name, 'Newbie');
  assert.equal(rankFor(1000).current.name, 'Side Character');
  assert.equal(rankFor(19535).current.name, 'Side Character');
  assert.equal(rankFor(19535).toNext, 465);
  assert.equal(rankFor(20000).current.name, 'Casual Watcher');
  assert.equal(rankFor(50000).current.name, 'Seasonal Viewer');
  assert.equal(rankFor(100000).current.name, 'Certified Weeb');
  assert.equal(rankFor(500000).current.name, 'Ascended Weeb');
  assert.equal(rankFor(999999).progress, 100);
  assert.equal(rankFor(999999).next, null);
});

test('Dhaka day boundary (UTC+6)', () => {
  assert.equal(dhakaDayKey(new Date('2026-12-16T17:59:00Z')), '2026-12-16'); // 23:59 Dhaka
  assert.equal(dhakaDayKey(new Date('2026-12-16T18:01:00Z')), '2026-12-17'); // 00:01 Dhaka
  assert.equal(prevDayKey('2026-12-17'), '2026-12-16');
  assert.equal(prevDayKey('2027-01-01'), '2026-12-31');
});

test('watch buckets: genuine watching crosses 10-min buckets', () => {
  const now = Date.parse('2026-12-16T12:10:00Z');
  // 9:50 -> 10:20 position, saved 30s later: crosses bucket 1
  assert.deepEqual(
    watchBucketsCrossed({ prev: { episode: 1, currentTime: 590, updatedAt: new Date(now - 30000) }, episode: 1, currentTime: 620, now }),
    [1],
  );
  // normal 30s progress saves inside a bucket: nothing yet
  assert.deepEqual(
    watchBucketsCrossed({ prev: { episode: 1, currentTime: 620, updatedAt: new Date(now - 30000) }, episode: 1, currentTime: 650, now }),
    [],
  );
});

test('watch buckets: seek / replay / first-save farming earns nothing', () => {
  const now = Date.parse('2026-12-16T12:10:00Z');
  // seek from 1:00 to 23:00 in 30 seconds
  assert.deepEqual(
    watchBucketsCrossed({ prev: { episode: 1, currentTime: 60, updatedAt: new Date(now - 30000) }, episode: 1, currentTime: 1380, now }),
    [],
  );
  // replayed identical save
  assert.deepEqual(
    watchBucketsCrossed({ prev: { episode: 1, currentTime: 620, updatedAt: new Date(now - 30000) }, episode: 1, currentTime: 620, now }),
    [],
  );
  // first-ever save already at 20:00 (no previous position)
  assert.deepEqual(watchBucketsCrossed({ prev: null, episode: 1, currentTime: 1200, now }), []);
  // episode changed
  assert.deepEqual(
    watchBucketsCrossed({ prev: { episode: 1, currentTime: 590, updatedAt: new Date(now - 30000) }, episode: 2, currentTime: 620, now }),
    [],
  );
  // backwards seek
  assert.deepEqual(
    watchBucketsCrossed({ prev: { episode: 1, currentTime: 900, updatedAt: new Date(now - 30000) }, episode: 1, currentTime: 100, now }),
    [],
  );
});

test('daily login + streak amounts', () => {
  assert.equal(streakFor(null, '2026-12-16', 0), 1);
  assert.equal(streakFor('2026-12-15', '2026-12-16', 3), 4);
  assert.equal(streakFor('2026-12-10', '2026-12-16', 9), 1); // missed days reset streak
  assert.equal(streakFor('2026-12-16', '2026-12-16', 4), 4); // same day, unchanged
  assert.equal(dailyAmount(1), 20);
  assert.equal(dailyAmount(2), 25);
  assert.equal(dailyAmount(11), 70);
  assert.equal(dailyAmount(99), 70); // bonus capped
});

test('rules match the popup text', () => {
  assert.equal(MANA_RULES.watchPer10Min, 2);
  assert.equal(MANA_RULES.watchEpisodeDailyCap, 10);
  assert.equal(MANA_RULES.comment, 5);
  assert.equal(MANA_RULES.commentDailyCap, 25);
  assert.equal(MANA_RULES.dailyLogin, 20);
});
