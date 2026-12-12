// AniList-shaped catalogue reads from the TenZora SEO D1 database
// (tenzora-seo, table `anime`, ~9.4k rows).
//
// WHY THIS EXISTS
// AniList answers 403/502 to Cloudflare egress IPs, so once the backend
// runs in a Worker its server-side AniList calls fail. The frontend already
// has a working escape hatch: on any non-2xx from /api/anime/* it retries
// through its proxy and then calls graphql.anilist.co directly from the
// user's browser, which AniList does answer. But a 200 is trusted and
// cached for 2 hours (CACHE_TTL.BROWSE) with NO fallback — including a 200
// whose media list is empty.
//
// THE RULE THAT FOLLOWS FROM THAT
// This module only ever returns a result it can serve correctly and
// non-empty. Anything the D1 catalogue cannot honestly answer — tags,
// release status, country of origin, English-dub availability, adult
// content, trending (the column exists but is NULL for every row), end
// dates, durations, favourites, a format the catalogue does not hold, or a
// query that simply matches nothing here — returns null, and the caller
// answers the original 502 so the browser gets exact AniList data instead
// of a plausible-looking approximation. Never widen this to "best effort":
// an empty or wrong 200 is the one outcome worse than the 502.
//
// WHAT D1 CANNOT FILL IN (returned as null / [], never invented)
//   status, nextAiringEpisode, countryOfOrigin, tags, idMal for all but a
//   handful of rows. The frontend was checked field by field: status is
//   only compared with === or rendered as `status || "UNKNOWN"`,
//   nextAiringEpisode is optional-chained everywhere, tags default to [],
//   and cleanMediaList() only drops isAdult === true. So cards render
//   correctly; the hover card says UNKNOWN status and no next-episode
//   badge appears on D1-served browse cards. Anime detail/watch pages do
//   not use these routes at all and keep full AniList data.
//
// READ BUDGET
// `anime` has no browse indexes, so one uncached query scans ~9.4k rows
// (COUNT(*) OVER() keeps the total in the same scan — no second COUNT
// query). D1 free allows 5M rows read/day, i.e. ~530 uncached scans/day
// for this feature alone, and the SEO renderer/sync share that budget.
// Callers therefore cache successful responses (DO memory, then KV, 2h —
// the same TTL the frontend already uses) so D1 is touched on cache misses
// only. optional-indexes.sql next to wrangler.jsonc cuts the scan further;
// this code is correct with or without it.

export const OFFICIAL_GENRES = new Set([
  'Action', 'Adventure', 'Comedy', 'Drama', 'Ecchi', 'Fantasy', 'Horror', 'Mahou Shoujo',
  'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life',
  'Sports', 'Supernatural', 'Thriller',
]);

// Formats the catalogue actually holds (see d1_schema.sql). MANGA / NOVEL /
// ONE_SHOT / MUSIC are valid AniList values the parser accepts, but serving
// a request that names one from D1 would silently drop that format.
const CATALOG_FORMATS = new Set(['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL']);

const SEASON_ORDER = "CASE season WHEN 'WINTER' THEN 1 WHEN 'SPRING' THEN 2 WHEN 'SUMMER' THEN 3 WHEN 'FALL' THEN 4 ELSE 0 END";
const ANILIST_ID = 'CAST(provider_anilist AS INTEGER)';

// AniList sort -> ORDER BY fragments. NULLs always last, in both directions,
// so a row with no score can never headline "highest rated".
// Deliberately ABSENT (caller must 502 -> browser-direct AniList):
//   TRENDING(_DESC)   trending is NULL for every row
//   END_DATE(_DESC)   no end date stored
//   DURATION(_DESC)   no runtime stored
//   STATUS(_DESC)     no release status stored
//   UPDATED_AT(_DESC) only episode-sync timestamps, not AniList's meaning
//   FAVOURITES(_DESC), CHAPTERS(_DESC), VOLUMES(_DESC)  not stored
// START_DATE is the one approximation, and it is bounded: the catalogue
// stores season + season_year, not a day, so ordering is exact to the
// season and popularity-ordered inside a season. Default browse therefore
// shows the current season first, most popular first, rather than AniList's
// exact premiere-day order.
function sortFragments(sort) {
  const desc = sort.endsWith('_DESC');
  const dir = desc ? 'DESC' : 'ASC';
  const base = desc ? sort.slice(0, -5) : sort;
  const nullsLast = (column) => [`(${column} IS NULL) ASC`, `${column} ${dir}`];
  switch (base) {
    case 'SCORE': return nullsLast('average_score');
    case 'POPULARITY': return nullsLast('popularity');
    case 'EPISODES': return nullsLast('episode_count');
    case 'ID': return [`${ANILIST_ID} ${dir}`];
    case 'FORMAT': return nullsLast('format');
    case 'TITLE_ROMAJI': return nullsLast('lower(title_romaji)');
    case 'TITLE_ENGLISH': return nullsLast('lower(title_english)');
    case 'TITLE_NATIVE': return nullsLast('title_native');
    case 'START_DATE':
      return ['(season_year IS NULL) ASC', `season_year ${dir}`, `${SEASON_ORDER} ${dir}`];
    default: return null;
  }
}

export function isMappableSort(sort, { hasSearch = false } = {}) {
  if (sort === 'SEARCH_MATCH') return hasSearch;
  return sortFragments(sort) !== null;
}

const BASE_WHERE = [
  'indexable = 1',
  "COALESCE(metadata_state, '') != 'error'",
  'provider_anilist IS NOT NULL',
  `${ANILIST_ID} > 0`,
  "title_canonical IS NOT NULL AND title_canonical != ''",
  // The catalogue's 18 genres are the SFW AniList set, but browse promises
  // isAdult=false, so keep the guard in SQL rather than trusting the data.
  `(genres IS NULL OR genres NOT LIKE '%"Hentai"%')`,
];

const COLUMNS = [
  'provider_anilist', 'provider_mal', 'title_canonical', 'title_english',
  'title_romaji', 'title_native', 'title_user_preferred', 'image', 'format',
  'episode_count', 'season', 'season_year', 'genres', 'average_score',
  'popularity', 'description',
].join(', ');

const SEARCH_COLUMNS = [
  'title_canonical', 'title_english', 'title_romaji', 'title_native',
  'titles_synonyms', 'search_aliases',
];

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

// "naruto shippuden" must match "Naruto: Shippuden", so matching is per
// token (every token somewhere in the title fields), not one substring.
// Capped at 5 tokens: D1 allows 100 bound parameters per statement.
export function searchTokens(text) {
  const raw = String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const useful = raw.filter((token) => token.length >= 2);
  return [...new Set(useful.length ? useful : raw)].slice(0, 5);
}

function searchClause(text, binds) {
  const tokens = searchTokens(text);
  if (!tokens.length) return null;
  return tokens.map((token) => {
    const parts = SEARCH_COLUMNS.map((column) => {
      binds.push(`%${escapeLike(token)}%`);
      return `${column} LIKE ? ESCAPE '\\'`;
    });
    return `(${parts.join(' OR ')})`;
  }).join(' AND ');
}

// Exact title first, then prefix, then phrase-anywhere, then token-only
// matches; popularity breaks ties inside each band.
function relevanceClause(text, binds) {
  const phrase = String(text).trim().toLowerCase();
  const main = ['title_english', 'title_romaji', 'title_canonical', 'title_user_preferred'];
  const exact = main.map((c) => { binds.push(phrase); return `lower(${c}) = ?`; }).join(' OR ');
  const prefix = main.map((c) => { binds.push(`${escapeLike(phrase)}%`); return `${c} LIKE ? ESCAPE '\\'`; }).join(' OR ');
  const inside = main.map((c) => { binds.push(`%${escapeLike(phrase)}%`); return `${c} LIKE ? ESCAPE '\\'`; }).join(' OR ');
  return `CASE WHEN ${exact} THEN 0 WHEN ${prefix} THEN 1 WHEN ${inside} THEN 2 ELSE 3 END ASC`;
}

function genreClause(genre, binds, { negate = false } = {}) {
  binds.push(genre);
  // Same json_each pattern the live SEO hub layer already uses.
  const exists = "EXISTS (SELECT 1 FROM json_each(anime.genres) AS je WHERE je.value = ?)";
  return negate
    ? `(genres IS NULL OR NOT json_valid(genres) OR NOT ${exists})`
    : `(genres IS NOT NULL AND json_valid(genres) AND ${exists})`;
}

function placeholders(values, binds) {
  values.forEach((value) => binds.push(value));
  return values.map(() => '?').join(', ');
}

function parseGenres(raw) {
  if (Array.isArray(raw)) return raw.filter((g) => typeof g === 'string');
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.filter((g) => typeof g === 'string') : [];
  } catch { return []; }
}

function intOrNull(value) {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

// Exactly the fields BROWSE_QUERY asks AniList for, in the same shape.
// coverImage repeats the one stored URL at all three sizes: the catalogue
// keeps a single (large) image, and inventing AniList CDN size variants
// would 404 for Kitsu-sourced rows.
export function rowToMedia(row) {
  const image = row.image || null;
  return {
    id: intOrNull(row.provider_anilist),
    idMal: intOrNull(row.provider_mal),
    title: {
      romaji: row.title_romaji || row.title_canonical || null,
      english: row.title_english || null,
      native: row.title_native || null,
      userPreferred: row.title_user_preferred || row.title_english || row.title_romaji || row.title_canonical || null,
    },
    coverImage: { extraLarge: image, large: image, medium: image },
    format: row.format || null,
    episodes: Number.isInteger(row.episode_count) ? row.episode_count : null,
    season: row.season || null,
    seasonYear: Number.isInteger(row.season_year) ? row.season_year : null,
    genres: parseGenres(row.genres),
    tags: [],
    nextAiringEpisode: null,
    averageScore: Number.isInteger(row.average_score) ? row.average_score : null,
    status: null,
    countryOfOrigin: null,
    isAdult: false,
  };
}

/**
 * Can D1 answer these (already normalised) browse variables correctly?
 * Returns a reason string when it cannot — logged, never sent to the client.
 */
export function unsupportedBrowseReason(variables) {
  if (variables.tag_in?.length) return 'tag_in (catalogue has no tags)';
  if (variables.status) return 'status (catalogue has no release status)';
  if (variables.country) return 'country (catalogue has no country of origin)';
  if (variables.withDub) return 'language=DUB (catalogue has no dub cast data)';
  if (variables.isAdult === true) return 'isAdult=true (catalogue is SFW)';
  const badGenre = (variables.genre_in || []).find((g) => !OFFICIAL_GENRES.has(g));
  if (badGenre) return `genre "${badGenre}" is not one of the 18 catalogue genres`;
  if ((variables.genre_in || []).length > 6) return 'more than 6 genres';
  const badFormat = (variables.format_in || []).find((f) => !CATALOG_FORMATS.has(f));
  if (badFormat) return `format ${badFormat} is not in the catalogue`;
  if (variables.search && !searchTokens(variables.search).length) return 'search text has no usable tokens';
  const badSort = (variables.sort || []).find((s) => !isMappableSort(s, { hasSearch: !!variables.search }));
  if (badSort) return `sort ${badSort} cannot be derived from the catalogue`;
  return null;
}

/**
 * One browse/search page from D1, or null when D1 must not answer
 * (unsupported query, or nothing matched — AniList may still have it).
 * Throws only on a real D1 error; the caller turns that into the same 502.
 */
export async function browseFromD1(db, variables) {
  if (!db || unsupportedBrowseReason(variables)) return null;

  const where = [...BASE_WHERE];
  const binds = [];
  if (variables.search) where.push(searchClause(variables.search, binds));
  if (variables.format_in?.length) where.push(`format IN (${placeholders(variables.format_in, binds)})`);
  // AniList genre_in is AND: a title must carry every selected genre.
  for (const genre of variables.genre_in || []) where.push(genreClause(genre, binds));
  if (variables.season) { where.push('season = ?'); binds.push(variables.season); }
  if (variables.seasonYear) { where.push('season_year = ?'); binds.push(variables.seasonYear); }
  if (variables.averageScore_greater !== undefined) {
    // AniList's _greater is strictly greater.
    where.push('average_score > ?');
    binds.push(variables.averageScore_greater);
  }

  const sorts = (variables.sort || []).filter((s) => s !== 'SEARCH_MATCH');
  const order = [];
  if (variables.search && !sorts.length) order.push(relevanceClause(variables.search, binds));
  for (const sort of sorts) order.push(...sortFragments(sort));
  order.push('(popularity IS NULL) ASC', 'popularity DESC', `${ANILIST_ID} ASC`);

  const perPage = variables.perPage;
  const page = variables.page;
  binds.push(perPage, (page - 1) * perPage);
  const sql = `SELECT ${COLUMNS}, COUNT(*) OVER() AS __total FROM anime`
    + ` WHERE ${where.join(' AND ')} ORDER BY ${order.join(', ')} LIMIT ? OFFSET ?`;
  const { results } = await db.prepare(sql).bind(...binds).all();
  const rows = (results || []).filter((row) => intOrNull(row.provider_anilist));
  if (!rows.length) return null; // empty here != empty on AniList -> 502

  const total = Number(rows[0].__total) || rows.length;
  return {
    success: true,
    media: rows.map(rowToMedia),
    pageInfo: {
      total,
      currentPage: page,
      lastPage: Math.max(1, Math.ceil(total / perPage)),
      hasNextPage: page * perPage < total,
      perPage,
    },
  };
}

// ---- AI recommendation cards ------------------------------------------------
// The AI route is different from browse: there is no browser fallback behind
// it, so a card list that ignores a constraint D1 does not store (tags,
// status, popularity ceiling) is strictly better than the current outcome
// on Cloudflare, which is no cards at all. Everything D1 does store is
// honoured, watched titles stay excluded, and aiController's existing
// relaxation ladder keeps working unchanged on top of this.

function rowToAiCard(row) {
  const media = rowToMedia(row);
  return {
    id: media.id,
    title: { romaji: media.title.romaji, english: media.title.english },
    description: row.description || null,
    siteUrl: `https://anilist.co/anime/${media.id}`,
    startDate: { year: media.seasonYear },
    coverImage: { large: media.coverImage.large },
    trailer: null,
    averageScore: media.averageScore,
    episodes: media.episodes,
    genres: media.genres,
    format: media.format,
    status: null,
  };
}

// AniList FuzzyDateInt is YYYYMMDD (20200101); the catalogue stores a year.
function fuzzyYear(value) {
  const year = Math.trunc(Number(value) / 10000);
  return year >= 1900 && year <= 2200 ? year : null;
}

export async function aiCardsFromD1(db, variables = {}) {
  if (!db) return [];
  const where = [...BASE_WHERE];
  const binds = [];

  const search = typeof variables.search === 'string' ? variables.search.trim() : '';
  if (search && searchTokens(search).length) where.push(searchClause(search, binds));
  for (const genre of (variables.genre_in || []).filter((g) => OFFICIAL_GENRES.has(g)).slice(0, 4)) {
    where.push(genreClause(genre, binds));
  }
  for (const genre of (variables.genre_not_in || []).filter((g) => OFFICIAL_GENRES.has(g)).slice(0, 4)) {
    where.push(genreClause(genre, binds, { negate: true }));
  }
  const formats = (variables.format_in || []).filter((f) => CATALOG_FORMATS.has(f));
  if (formats.length) where.push(`format IN (${placeholders(formats, binds)})`);
  if (['WINTER', 'SPRING', 'SUMMER', 'FALL'].includes(variables.season)) {
    where.push('season = ?'); binds.push(variables.season);
  }
  const from = fuzzyYear(variables.startDate_greater);
  const to = fuzzyYear(variables.startDate_lesser);
  if (from) { where.push('season_year >= ?'); binds.push(from); }
  if (to) { where.push('season_year <= ?'); binds.push(to); }
  if (Number.isFinite(variables.averageScore_greater)) {
    where.push('average_score > ?'); binds.push(variables.averageScore_greater);
  }
  // tag_in / tag_not_in / status / popularity_lesser: not stored (and the
  // catalogue's popularity is not on AniList's scale, so a ceiling copied
  // across would be meaningless). Ignored on purpose — see header.

  const order = [];
  const sorts = (variables.sort || []).filter((s) => s !== 'SEARCH_MATCH' && sortFragments(s));
  if (search && !sorts.length) order.push(relevanceClause(search, binds));
  for (const sort of sorts) order.push(...sortFragments(sort));
  order.push('(popularity IS NULL) ASC', 'popularity DESC', `${ANILIST_ID} ASC`);

  // Watched-title exclusion last, trimmed to D1's 100-parameter ceiling.
  const excluded = [...new Set((variables.id_not_in || []).map(intOrNull).filter(Boolean))]
    .slice(0, Math.max(0, 96 - binds.length));
  if (excluded.length) where.push(`${ANILIST_ID} NOT IN (${placeholders(excluded, binds)})`);

  const perPage = Math.min(50, Math.max(1, Number.parseInt(variables.perPage, 10) || 12));
  const page = Math.min(20, Math.max(1, Number.parseInt(variables.page, 10) || 1));
  binds.push(perPage, (page - 1) * perPage);
  const sql = `SELECT ${COLUMNS} FROM anime WHERE ${where.join(' AND ')}`
    + ` ORDER BY ${order.join(', ')} LIMIT ? OFFSET ?`;
  const { results } = await db.prepare(sql).bind(...binds).all();
  return (results || []).filter((row) => intOrNull(row.provider_anilist)).map(rowToAiCard);
}

// ---- Response cache: DO memory, then KV ------------------------------------
// One Durable Object serves the whole backend, so an in-memory map is a real
// shared cache while it stays warm; KV covers eviction and redeploys. 2h
// matches the frontend's own browse TTL, so nothing gets staler than it
// already was. Only successful, non-empty D1 pages are ever stored — a 502
// must stay a 502 so the browser fallback keeps running.

export const CACHE_TTL_SECONDS = 2 * 60 * 60;
const MEMORY_LIMIT = 400;
const memory = new Map();

export function clearCatalogMemoryCache() { memory.clear(); }

export async function catalogCacheKey(kind, variables) {
  const canonical = JSON.stringify(variables, Object.keys(variables).sort());
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `backend-anime:v2:${kind}:${hex}`;
}

export async function readCatalogCache(kv, key) {
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return { payload: hit.payload, source: 'd1-memory-cache' };
  if (hit) memory.delete(key);
  if (!kv) return null;
  try {
    const raw = await kv.get(key);
    if (!raw) return null;
    const payload = JSON.parse(raw);
    if (!payload?.media?.length) return null;
    remember(key, payload);
    return { payload, source: 'd1-kv-cache' };
  } catch { return null; } // a cache must never be able to break browse
}

function remember(key, payload) {
  if (memory.size >= MEMORY_LIMIT) memory.delete(memory.keys().next().value);
  memory.set(key, { payload, expires: Date.now() + CACHE_TTL_SECONDS * 1000 });
}

export async function writeCatalogCache(kv, key, payload) {
  if (!payload?.media?.length) return;
  remember(key, payload);
  if (!kv) return;
  try {
    // KV free tier is 1,000 writes/day. Unique browse/search combinations
    // at this site's size stay far below that, and if the cap is ever hit
    // the put simply fails here and D1 keeps answering.
    await kv.put(key, JSON.stringify(payload), { expirationTtl: CACHE_TTL_SECONDS });
  } catch { /* see above */ }
}
