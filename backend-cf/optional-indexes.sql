-- OPTIONAL browse indexes for tenzora-seo. NOT required, NOT run by any
-- code in this package, and NOT recommended on day one.
--
-- The backend caches every successful browse/search page for 2 hours (DO
-- memory, then KV), so D1 only sees cache misses. Measure first: if the
-- Cloudflare dashboard shows D1 rows-read staying comfortably inside the
-- 5M/day free allowance alongside the SEO renderer and sync, these indexes
-- buy nothing and cost writes forever.
--
-- COST, honestly:
--   * Building one index over ~9,388 rows costs roughly 9.4k rows written.
--     All four below is ~37.5k of the 100k rows-written/day free allowance,
--     on top of whatever the discovery/episode sync writes that day.
--     Run at most one or two on a quiet day, never all four with a backfill.
--   * Every later sync upsert also updates each index, so daily write cost
--     rises permanently. That is the real price, not the build.
--   * Search (LIKE '%token%' over six title columns) cannot use any of
--     these; only the sorted/filtered browse pages get cheaper.
--
-- Before running any of them, check the plan actually changes:
--   EXPLAIN QUERY PLAN SELECT ... ;   -- the exact SQL is in
--                                     -- src/utils/d1Catalog.js
-- and compare rows_read in the D1 dashboard before/after. Drop any index
-- that does not measurably pay for itself:
--   DROP INDEX idx_anime_browse_popularity;   -- etc.

-- Default browse is START_DATE_DESC (season_year, then season), so this is
-- the one with the best chance of paying for itself.
CREATE INDEX IF NOT EXISTS idx_anime_browse_recent
  ON anime (indexable, season_year DESC, season, popularity DESC);

-- Popular browse + the popularity tiebreak every other sort ends with.
CREATE INDEX IF NOT EXISTS idx_anime_browse_popularity
  ON anime (indexable, popularity DESC);

-- Highest-rated browse and the AI cards' score floor.
CREATE INDEX IF NOT EXISTS idx_anime_browse_score
  ON anime (indexable, average_score DESC);

-- Season/format filtered browse.
CREATE INDEX IF NOT EXISTS idx_anime_browse_season_format
  ON anime (indexable, season, season_year, format);
