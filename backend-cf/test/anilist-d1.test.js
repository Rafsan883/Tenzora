// AniList-on-Cloudflare fix: D1 catalogue browse/search + AI cards.
//
// The "fake" D1 is a real SQLite database (node:sqlite) with the production
// `anime` table, so every statement in src/utils/d1Catalog.js is parsed and
// executed by the same engine D1 runs — a SQL typo cannot pass here. KV is
// an in-memory map that records TTLs. AniList itself is stubbed on the axios
// instance the controller imported, so no test touches the network.
//
// The behaviour under test that matters most: anything D1 cannot answer
// correctly and non-empty must come back as the ORIGINAL 502, because the
// frontend caches a 200 for 2 hours and skips its browser-direct AniList
// fallback.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import axios from 'axios';
import { browseAnime, searchAnime, animeSchedule } from '../src/controllers/animeController.js';
import { setCfBindings, clearCfBindings } from '../src/utils/cfBindings.js';
import { aiCardsFromD1, clearCatalogMemoryCache, searchTokens } from '../src/utils/d1Catalog.js';

const ANIME_DDL = `CREATE TABLE anime (
  canonical_id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title_canonical TEXT,
  title_english TEXT, title_romaji TEXT, title_native TEXT, title_user_preferred TEXT,
  titles_synonyms TEXT, titles_localized TEXT, search_aliases TEXT, character_aliases TEXT,
  provider_anilist TEXT, provider_mal TEXT, provider_kitsu TEXT, provider_anizip TEXT,
  format TEXT, season TEXT, season_number INTEGER, season_year INTEGER, part INTEGER,
  description TEXT, image TEXT, banner_image TEXT, episode_count INTEGER, genres TEXT,
  popularity INTEGER, average_score INTEGER, trending INTEGER, hindi_dub INTEGER,
  metadata_state TEXT, indexable INTEGER NOT NULL DEFAULT 1, revision INTEGER,
  last_fetched_at TEXT, last_episode_updated_at TEXT, content_updated_at TEXT, updated_at TEXT)`;

function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(ANIME_DDL);
  const insert = sqlite.prepare(`INSERT INTO anime (canonical_id, slug, title_canonical,
    title_english, title_romaji, title_native, title_user_preferred, titles_synonyms,
    search_aliases, provider_anilist, provider_mal, format, season, season_year, description,
    image, episode_count, genres, popularity, average_score, trending, metadata_state, indexable)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  let n = 0;
  const add = (row) => {
    n += 1;
    insert.run(`c${n}`, `slug-${n}`, row.canonical ?? row.english ?? `Title ${n}`,
      row.english ?? null, row.romaji ?? null, row.native ?? null, row.english ?? null,
      JSON.stringify(row.synonyms ?? []), JSON.stringify(row.aliases ?? []),
      row.anilist === undefined ? String(1000 + n) : row.anilist, row.mal ?? null,
      row.format ?? 'TV', row.season ?? 'FALL', row.year ?? 2024,
      row.description ?? 'A long enough description for a catalogue row.',
      row.image ?? `https://img.example/${n}.jpg`, row.episodes ?? 12,
      JSON.stringify(row.genres ?? ['Action']), row.popularity ?? n * 10,
      row.score === undefined ? 70 : row.score, null, row.state ?? 'complete', row.indexable ?? 1);
  };

  add({ english: 'Naruto: Shippuden', romaji: 'Naruto: Shippuuden', anilist: '1735', mal: '1735', genres: ['Action', 'Adventure'], popularity: 900000, score: 82, year: 2007, season: 'WINTER', episodes: 500 });
  add({ english: 'Naruto', romaji: 'Naruto', anilist: '20', genres: ['Action'], popularity: 800000, score: 79, year: 2002, season: 'FALL', episodes: 220 });
  add({ english: 'Attack on Titan', romaji: 'Shingeki no Kyojin', anilist: '16498', genres: ['Action', 'Drama'], popularity: 990000, score: 89, year: 2013, season: 'SPRING', episodes: 25, aliases: ['aot', 'snk'] });
  add({ english: 'Frieren: Beyond Journey\'s End', romaji: 'Sousou no Frieren', anilist: '154587', genres: ['Adventure', 'Drama', 'Fantasy'], popularity: 500000, score: 91, year: 2023, season: 'FALL' });
  add({ english: 'Your Name', romaji: 'Kimi no Na wa', anilist: '21519', format: 'MOVIE', genres: ['Drama', 'Romance', 'Supernatural'], popularity: 700000, score: 89, year: 2016, season: 'SUMMER', episodes: 1 });
  add({ english: 'Brand New Season Show', anilist: '190001', genres: ['Comedy'], popularity: 100, score: null, year: 2026, season: 'FALL' });
  add({ english: 'Winter 2026 Show', anilist: '190002', genres: ['Comedy'], popularity: 999999, score: 60, year: 2026, season: 'WINTER' });
  add({ english: 'Hidden Row', anilist: '190003', indexable: 0, popularity: 9999999, score: 99 });
  add({ english: 'Broken Row', anilist: '190004', state: 'error', popularity: 9999998, score: 99 });
  add({ english: 'No AniList Id', anilist: null, popularity: 9999997, score: 99 });
  add({ english: 'Adult Row', anilist: '190005', genres: ['Hentai'], popularity: 9999996, score: 99 });
  for (let i = 0; i < 40; i += 1) {
    add({ english: `Filler Anime ${i}`, anilist: String(200000 + i), genres: ['Action'], popularity: 1000 + i, score: 65, year: 2020, season: 'SPRING' });
  }

  const db = {
    queries: 0,
    prepare(sql) {
      return {
        bind(...binds) {
          return {
            all: async () => { db.queries += 1; return { results: sqlite.prepare(sql).all(...binds) }; },
          };
        },
      };
    },
  };
  return { db, sqlite };
}

function makeKv() {
  const store = new Map();
  return {
    store, puts: [],
    get: async (key) => store.get(key) ?? null,
    put: async (key, value, options) => { store.set(key, value); makeKv.last = options; },
  };
}

function mockRes() {
  return {
    statusCode: 200, headers: {}, body: null,
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

let db; let sqlite; let kv;
const call = async (handler, query) => { const res = mockRes(); await handler({ query }, res); return res; };
const browse = (query = {}) => call(browseAnime, query);

beforeEach(() => {
  ({ db, sqlite } = makeDb());
  kv = makeKv();
  kv.put = async (key, value, options) => { kv.store.set(key, value); kv.puts.push({ key, options }); };
  clearCatalogMemoryCache();
  setCfBindings({ DB: db, ANIKO_CACHE: kv });
  axios.post = async () => { const e = new Error('Request failed with status code 403'); e.response = { status: 403 }; throw e; };
});

const MEDIA_KEYS = ['averageScore', 'countryOfOrigin', 'coverImage', 'episodes', 'format', 'genres',
  'id', 'idMal', 'isAdult', 'nextAiringEpisode', 'season', 'seasonYear', 'status', 'tags', 'title'];

test('default browse is served from D1 in the exact original shape', async () => {
  const res = await browse();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ['media', 'pageInfo', 'success']);
  assert.equal(res.body.success, true);
  assert.deepEqual(Object.keys(res.body.pageInfo).sort(),
    ['currentPage', 'hasNextPage', 'lastPage', 'perPage', 'total']);
  assert.equal(res.body.pageInfo.perPage, 30);
  assert.equal(res.body.pageInfo.currentPage, 1);
  assert.equal(res.headers['x-tenzora-source'], 'd1');
  assert.match(res.headers['cache-control'], /max-age=300/);
  const media = res.body.media[0];
  assert.deepEqual(Object.keys(media).sort(), MEDIA_KEYS);
  assert.deepEqual(Object.keys(media.title).sort(), ['english', 'native', 'romaji', 'userPreferred']);
  assert.deepEqual(Object.keys(media.coverImage).sort(), ['extraLarge', 'large', 'medium']);
  assert.equal(typeof media.id, 'number');
  // Nothing invented for columns the catalogue does not have.
  assert.equal(media.status, null);
  assert.equal(media.nextAiringEpisode, null);
  assert.equal(media.countryOfOrigin, null);
  assert.deepEqual(media.tags, []);
  assert.equal(media.isAdult, false);
});

test('default sort puts the newest season first, not the most popular row', async () => {
  const res = await browse();
  assert.equal(res.body.media[0].title.english, 'Brand New Season Show'); // FALL 2026
  assert.equal(res.body.media[1].title.english, 'Winter 2026 Show');
});

test('unusable catalogue rows never reach browse', async () => {
  const res = await browse({ sort: 'POPULARITY_DESC', perPage: '50' });
  const titles = res.body.media.map((m) => m.title.english);
  for (const bad of ['Hidden Row', 'Broken Row', 'No AniList Id', 'Adult Row']) {
    assert.ok(!titles.includes(bad), bad);
  }
  assert.equal(res.body.pageInfo.total, 47);
});

test('popularity sort, pagination and totals agree', async () => {
  const page1 = await browse({ sort: 'POPULARITY_DESC', perPage: '10', page: '1' });
  assert.equal(page1.body.media[0].title.english, 'Winter 2026 Show');
  assert.equal(page1.body.pageInfo.total, 47);
  assert.equal(page1.body.pageInfo.lastPage, 5);
  assert.equal(page1.body.pageInfo.hasNextPage, true);
  const page5 = await browse({ sort: 'POPULARITY_DESC', perPage: '10', page: '5' });
  assert.equal(page5.body.media.length, 7);
  assert.equal(page5.body.pageInfo.hasNextPage, false);
  const ids = new Set([...page1.body.media, ...page5.body.media].map((m) => m.id));
  assert.equal(ids.size, 17); // no row repeated across pages
});

test('score sort keeps unscored rows last', async () => {
  const res = await browse({ sort: 'SCORE_DESC', perPage: '50' });
  assert.equal(res.body.media[0].averageScore, 91);
  assert.equal(res.body.media.at(-1).averageScore, null);
});

test('genre (AND), format, season, year and rating filters combine', async () => {
  const drama = await browse({ genre_in: ['Drama'], sort: 'POPULARITY_DESC' });
  assert.deepEqual(drama.body.media.map((m) => m.id), [16498, 21519, 154587]);
  const both = await browse({ genre_in: ['Drama', 'Fantasy'] });
  assert.deepEqual(both.body.media.map((m) => m.id), [154587]);
  const movie = await browse({ format_in: ['MOVIE'] });
  assert.deepEqual(movie.body.media.map((m) => m.id), [21519]);
  const season = await browse({ season: 'FALL', seasonYear: '2023' });
  assert.deepEqual(season.body.media.map((m) => m.id), [154587]);
  // AniList _greater is strict: 89 must not include the two 89s.
  const rated = await browse({ averageScore_greater: '89' });
  assert.deepEqual(rated.body.media.map((m) => m.averageScore), [91]);
});

test('frontend genre list splits official genres from tags exactly as before', async () => {
  const ok = await browse({ genres: ['Drama'] });
  assert.equal(ok.statusCode, 200);
  const tag = await browse({ genres: ['Isekai'] }); // parser routes this to tag_in
  assert.equal(tag.statusCode, 502);
});

test('search matches per token and ranks the exact title first', async () => {
  const res = await call(searchAnime, { q: 'naruto shippuden' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.media[0].id, 1735); // "Naruto: Shippuden", punctuation and all
  const exact = await call(searchAnime, { q: 'Naruto' });
  assert.equal(exact.body.media[0].id, 20);
  const alias = await call(searchAnime, { q: 'shingeki' });
  assert.equal(alias.body.media[0].id, 16498);
  assert.equal(res.body.pageInfo.perPage, 15);
});

test('browse text search keeps filters and an explicit sort', async () => {
  const res = await browse({ search: 'filler anime', sort: 'POPULARITY_DESC', perPage: '5' });
  assert.equal(res.body.pageInfo.total, 40);
  assert.equal(res.body.media[0].title.english, 'Filler Anime 39');
});

test('empty search query keeps the original empty 200', async () => {
  const res = await call(searchAnime, { q: '   ' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.media, []);
  assert.equal(db.queries, 0);
});

// The heart of the fix.
for (const [name, query] of Object.entries({
  'trending sort (column is NULL for every row)': { sort: 'TRENDING_DESC' },
  'end-date sort': { sort: 'END_DATE_DESC' },
  'duration sort': { sort: 'DURATION_DESC' },
  'favourites sort': { sort: 'FAVOURITES_DESC' },
  'status sort': { sort: 'STATUS_DESC' },
  'updated-at sort': { sort: 'UPDATED_AT_DESC' },
  'trending hidden behind a mappable sort': { sort: ['POPULARITY_DESC', 'TRENDING_DESC'] },
  'tag filter': { tag_in: ['Isekai'] },
  'releasing status': { status: 'RELEASING' },
  'country filter': { country: 'JP' },
  'english dub': { language: ['DUB'] },
  'adult content': { isAdult: 'true' },
  'non-catalogue genre': { genre_in: ['Hentai'] },
  'manga format': { format_in: ['MANGA'] },
  'manga mixed with TV': { format_in: ['TV', 'MANGA'] },
})) {
  test(`unsupported query returns the original 502: ${name}`, async () => {
    const res = await browse(query);
    assert.equal(res.statusCode, 502);
    assert.deepEqual(res.body, { success: false, message: 'AniList browse is unavailable' });
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(db.queries, 0, 'must not even scan D1');
    assert.equal(kv.store.size, 0, 'a 502 is never cached');
  });
}

test('no catalogue match is a 502, never an empty 200', async () => {
  for (const res of [
    await call(searchAnime, { q: 'some anime the catalogue has never heard of' }),
    await browse({ season: 'WINTER', seasonYear: '1991' }),
    await browse({ sort: 'POPULARITY_DESC', page: '99' }),
    await call(searchAnime, { q: '%' }),
  ]) {
    assert.equal(res.statusCode, 502);
    assert.equal(res.body.success, false);
  }
  assert.equal(kv.store.size, 0);
});

test('a D1 failure degrades to the same 502, not a 500', async () => {
  setCfBindings({ DB: { prepare: () => ({ bind: () => ({ all: async () => { throw new Error('D1_ERROR'); } }) }) }, ANIKO_CACHE: kv });
  const res = await browse({ sort: 'POPULARITY_DESC' });
  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.body, { success: false, message: 'AniList browse is unavailable' });
});

test('search text cannot inject SQL', async () => {
  const res = await call(searchAnime, { q: "'; DROP TABLE anime; --" });
  assert.equal(res.statusCode, 502);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM anime').get().n, 51);
  assert.deepEqual(searchTokens('100% _x_'), ['100']);
});

test('repeat pages come from memory, then KV, without touching D1', async () => {
  const first = await browse({ sort: 'POPULARITY_DESC' });
  assert.equal(db.queries, 1);
  assert.equal(kv.puts.length, 1);
  assert.equal(kv.puts[0].options.expirationTtl, 7200);
  assert.match(kv.puts[0].key, /^backend-anime:v2:browse:[0-9a-f]{64}$/);

  const second = await browse({ sort: 'POPULARITY_DESC' });
  assert.equal(second.headers['x-tenzora-source'], 'd1-memory-cache');
  assert.equal(db.queries, 1);

  clearCatalogMemoryCache(); // Durable Object evicted
  const third = await browse({ sort: 'POPULARITY_DESC' });
  assert.equal(third.headers['x-tenzora-source'], 'd1-kv-cache');
  assert.equal(db.queries, 1);
  assert.deepEqual(third.body, first.body);

  await browse({ sort: 'SCORE_DESC' }); // a different page still reads D1
  assert.equal(db.queries, 2);
});

test('a broken KV cannot break browse', async () => {
  setCfBindings({ DB: db, ANIKO_CACHE: { get: async () => { throw new Error('kv down'); }, put: async () => { throw new Error('kv quota'); } } });
  const res = await browse({ sort: 'POPULARITY_DESC' });
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.media.length > 0);
});

test('idMal is an integer when known and null when not', async () => {
  const res = await call(searchAnime, { q: 'naruto shippuden' });
  assert.equal(res.body.media[0].idMal, 1735);
  const other = await call(searchAnime, { q: 'frieren' });
  assert.equal(other.body.media[0].idMal, null);
});

test('parser limits are the original ones', async () => {
  const res = await browse({ sort: 'POPULARITY_DESC', perPage: '5000' });
  assert.equal(res.body.pageInfo.perPage, 50);
});

test('schedule is unchanged: AniList refusal becomes the fallback 502', async () => {
  const res = await call(animeSchedule, { startTimestamp: '1797000000', endTimestamp: '1797086400' });
  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.body, { success: false, message: 'AniList schedule is unavailable' });
  assert.equal(db.queries, 0, 'schedule must never be invented from the catalogue');
});

test('schedule still validates bounds and passes real AniList data through', async () => {
  assert.equal((await call(animeSchedule, {})).statusCode, 400);
  axios.post = async () => ({ data: { data: { Page: { pageInfo: { total: 1, hasNextPage: false }, airingSchedules: [{ id: 1, airingAt: 1797003600, episode: 7, media: { id: 16498 } }] } } } });
  const res = await call(animeSchedule, { startTimestamp: '1797000000', endTimestamp: '1797086400' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.entries[0].episode, 7);
  assert.deepEqual(res.body.bounds, { start: 1797000000, end: 1797086400 });
});

test('without a D1 binding the original AniList path runs (Render rollback)', async () => {
  clearCfBindings();
  let seen;
  axios.post = async (url, payload) => {
    seen = payload;
    return { data: { data: { Page: { pageInfo: { total: 1, currentPage: 1, lastPage: 1, hasNextPage: false, perPage: 30 }, media: [{ id: 1, status: 'RELEASING' }] } } } };
  };
  const res = await browse({ sort: 'TRENDING_DESC', status: 'RELEASING' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.media[0].status, 'RELEASING');
  assert.deepEqual(seen.variables.sort, ['TRENDING_DESC']);
});

test('AI cards: genre, score floor and watched titles honoured, card shape exact', async () => {
  const cards = await aiCardsFromD1(db, {
    genre_in: ['Action'], averageScore_greater: 60, id_not_in: [16498, 20],
    sort: ['POPULARITY_DESC'], perPage: 12, page: 1,
  });
  assert.ok(cards.length >= 4);
  assert.ok(!cards.some((c) => [16498, 20].includes(c.id)));
  assert.equal(cards[0].id, 1735);
  assert.deepEqual(Object.keys(cards[0]).sort(), ['averageScore', 'coverImage', 'description',
    'episodes', 'format', 'genres', 'id', 'siteUrl', 'startDate', 'status', 'title', 'trailer']);
  assert.deepEqual(Object.keys(cards[0].title).sort(), ['english', 'romaji']);
  assert.equal(cards[0].startDate.year, 2007);
  assert.equal(cards[0].siteUrl, 'https://anilist.co/anime/1735');
  assert.ok(cards[0].coverImage.large);
});

test('AI cards: named-title lookup, year range, and unstored constraints', async () => {
  const found = await aiCardsFromD1(db, { search: 'attack on titan', perPage: 1, sort: ['SEARCH_MATCH'] });
  assert.equal(found[0].id, 16498);
  assert.deepEqual(found[0].genres, ['Action', 'Drama']); // feeds "anime like X"

  const nineties = await aiCardsFromD1(db, { startDate_greater: 20000101, startDate_lesser: 20101231, sort: ['POPULARITY_DESC'] });
  assert.deepEqual(nineties.map((c) => c.id), [1735, 20]);

  // Tags/status/popularity ceiling are not in D1 and there is no browser
  // fallback behind the AI route, so cards must still come back.
  const cards = await aiCardsFromD1(db, {
    genre_in: ['Drama'], tag_in: ['Time Travel'], status: 'FINISHED',
    popularity_lesser: 100000, averageScore_greater: 60, sort: ['SCORE_DESC'],
  });
  assert.equal(cards[0].id, 154587);

  const excludedGenre = await aiCardsFromD1(db, { genre_in: ['Action'], genre_not_in: ['Drama'], sort: ['POPULARITY_DESC'], perPage: 3 });
  assert.ok(!excludedGenre.some((c) => c.id === 16498));

  const pool = await aiCardsFromD1(db, { sort: ['POPULARITY_DESC'], perPage: 12, page: 1 });
  assert.equal(pool.length, 12); // the ladder's guaranteed final step
});

test('AI cards: a huge watched list stays inside the D1 parameter limit', async () => {
  const cards = await aiCardsFromD1(db, {
    search: 'filler anime extra words here', genre_in: ['Action', 'Drama', 'Comedy', 'Fantasy'],
    id_not_in: Array.from({ length: 400 }, (_, i) => 300000 + i), perPage: 12,
  });
  assert.ok(Array.isArray(cards));
});

test('wrangler declares the D1 and KV bindings the code reads', () => {
  const cfg = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(cfg.d1_databases, [{ binding: 'DB', database_id: '64b254af-eb9b-4853-b4ec-5afe0a50fc38', database_name: 'tenzora-seo' }]);
  assert.deepEqual(cfg.kv_namespaces, [{ binding: 'ANIKO_CACHE', id: '7256af183c224223ae9c90a024843aa9' }]);
  assert.equal(cfg.name, 'tenzora-backend');
  assert.equal(cfg.durable_objects.bindings[0].class_name, 'BackendCore');
  const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  assert.match(worker, /setCfBindings\(this\.env\)/);
});

test('the AI controller still loads with the catalogue fallback wired in', async () => {
  const mod = await import('../src/controllers/aiController.js');
  assert.ok(Object.keys(mod).length > 0);
});

// Shapes copied from the real frontend (searchQueryAdapter.js +
// buildAnimeProxyPath), not invented: arrays repeat the key, the raw genre
// list rides along beside genre_in, and text search sends no sort.
test('the exact parameter shapes the Browse page sends', async () => {
  const genrePage = await browse({
    page: '1', perPage: '30', sort: ['POPULARITY_DESC'],
    genre_in: ['Drama'], genres: ['Drama'],
  });
  assert.equal(genrePage.statusCode, 200);
  assert.equal(genrePage.body.pageInfo.total, 3); // genre not applied twice

  const subOnly = await browse({ page: '1', perPage: '30', sort: ['SCORE_DESC'], language: ['SUB'] });
  assert.equal(subOnly.statusCode, 200);

  const textSearch = await browse({ page: '1', perPage: '50', search: 'frieren' });
  assert.equal(textSearch.body.media[0].id, 154587);

  // "Avant Garde" maps to Psychological in the frontend, but the raw list
  // still names a tag the catalogue does not hold. The old backend sent that
  // bogus tag to AniList; a 502 here lets the browser ask AniList cleanly.
  const avantGarde = await browse({ genre_in: ['Psychological'], genres: ['Avant Garde'] });
  assert.equal(avantGarde.statusCode, 502);

  // Navbar "Popular" and Home "View All" links.
  assert.equal((await browse({ sort: ['POPULARITY_DESC'] })).statusCode, 200);
  assert.equal((await browse({ sort: ['SCORE_DESC'] })).statusCode, 200);
  assert.equal((await browse({ sort: ['START_DATE_DESC'] })).statusCode, 200);
  assert.equal((await browse({ sort: ['TRENDING_DESC'] })).statusCode, 502);
});

test('remaining mappable sorts and SEARCH_MATCH rules', async () => {
  assert.equal((await browse({ sort: 'TITLE_ROMAJI', perPage: '3' })).statusCode, 200);
  assert.equal((await browse({ sort: 'EPISODES_DESC' })).body.media[0].episodes, 500);
  assert.equal((await browse({ sort: 'ID' })).body.media[0].id, 20);
  assert.equal((await browse({ sort: ['SCORE_DESC', 'POPULARITY_DESC'] })).statusCode, 200);
  assert.equal((await browse({ sort: 'SEARCH_MATCH' })).statusCode, 502);
  assert.equal((await browse({ sort: 'SEARCH_MATCH', search: 'naruto' })).body.media[0].id, 20);
  assert.equal((await browse({ sort: 'START_DATE' })).body.media[0].seasonYear, 2002);
});
