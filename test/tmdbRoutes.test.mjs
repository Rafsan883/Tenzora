import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest as middlewareOnRequest } from '../functions/_middleware.js';
import { onRequestGet as tmdbEpisodesGet, onRequestOptions as tmdbEpisodesOptions } from '../functions/api/tmdb/episodes/[id].js';
import { onRequestGet as tmdbProxyGet, onRequestOptions as tmdbProxyOptions } from '../functions/api/tmdb/proxy.js';

test('middleware lets /api/tmdb/* pass through to local Pages Functions', async () => {
  let nextCalled = 0;
  const sentinel = new Response('next-ok', { status: 200 });

  for (const path of ['/api/tmdb/episodes/21', '/api/tmdb/proxy?path=search%2Fmulti&query=One%20Piece']) {
    const res = await middlewareOnRequest({
      request: new Request(`https://tenzora.pages.dev${path}`),
      env: {},
      next: async () => {
        nextCalled += 1;
        return sentinel;
      },
    });
    assert.equal(res, sentinel);
  }
  assert.equal(nextCalled, 2);

  // Unconfigured non-local metadata paths still return 503 when METADATA_API_URL is unset.
  const other = await middlewareOnRequest({
    request: new Request('https://tenzora.pages.dev/api/kitsu/episodes/21'),
    env: {},
    next: async () => sentinel,
  });
  assert.equal(other.status, 503);
});

test('tmdb episodes function validates id and returns AniZip episode map', async t => {
  const preflight = tmdbEpisodesOptions();
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');

  const bad = await tmdbEpisodesGet({ params: { id: 'not-a-number' } });
  assert.equal(bad.status, 400);

  let requestedUrl = '';
  t.mock.method(globalThis, 'fetch', async url => {
    requestedUrl = String(url);
    return Response.json({
      episodes: { '1': { episodeNumber: 1, title: { en: "I'm Luffy!" } } },
      mappings: { anilist_id: 21, themoviedb_id: 37854 },
    });
  });

  const ok = await tmdbEpisodesGet({ params: { id: '21' } });
  assert.equal(ok.status, 200);
  assert.equal(requestedUrl, 'https://api.ani.zip/mappings?anilist_id=21');
  assert.equal(ok.headers.get('Cache-Control'), 'public, max-age=3600');
  const body = await ok.json();
  assert.equal(body.success, true);
  assert.equal(body.episodes['1'].title.en, "I'm Luffy!");
});

test('tmdb episodes function handles upstream outage with 502', async t => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('network down');
  });
  const res = await tmdbEpisodesGet({ params: { id: '21' } });
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.deepEqual(body.episodes, {});
});

test('tmdb proxy function strictly allowlists read paths and parameters', async t => {
  const preflight = tmdbProxyOptions();
  assert.equal(preflight.status, 204);

  const blocked = await tmdbProxyGet({
    request: new Request('https://tenzora.pages.dev/api/tmdb/proxy?path=account'),
    env: { TMDB_API_KEY: 'test-tmdb-key' },
  });
  assert.equal(blocked.status, 400);

  const traversal = await tmdbProxyGet({
    request: new Request('https://tenzora.pages.dev/api/tmdb/proxy?path=../tv/37854/images'),
    env: { TMDB_API_KEY: 'test-tmdb-key' },
  });
  assert.equal(traversal.status, 400);

  const noKey = await tmdbProxyGet({
    request: new Request('https://tenzora.pages.dev/api/tmdb/proxy?path=search/multi&query=One%20Piece'),
    env: {},
  });
  assert.equal(noKey.status, 503);

  let fetchedUrl = '';
  t.mock.method(globalThis, 'fetch', async url => {
    fetchedUrl = String(url);
    return Response.json({ page: 1, results: [{ id: 37854, media_type: 'tv' }] });
  });

  const ok = await tmdbProxyGet({
    request: new Request('https://tenzora.pages.dev/api/tmdb/proxy?path=search/multi&query=One+Piece&evil=dropme'),
    env: { TMDB_API_KEY: 'test-tmdb-key' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Cache-Control'), 'public, max-age=21600');
  const parsedUrl = new URL(fetchedUrl);
  assert.equal(parsedUrl.origin, 'https://api.themoviedb.org');
  assert.equal(parsedUrl.pathname, '/3/search/multi');
  assert.equal(parsedUrl.searchParams.get('query'), 'One Piece');
  assert.equal(parsedUrl.searchParams.get('api_key'), 'test-tmdb-key');
  assert.equal(parsedUrl.searchParams.get('evil'), null);
  const body = await ok.json();
  assert.equal(body.results[0].id, 37854);
});

test('tmdb proxy returns 502 without leaking API key on upstream failure', async t => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('upstream fail');
  });
  const res = await tmdbProxyGet({
    request: new Request('https://tenzora.pages.dev/api/tmdb/proxy?path=tv/37854/images'),
    env: { TMDB_API_KEY: 'super-secret-do-not-leak' },
  });
  assert.equal(res.status, 502);
  const txt = await res.text();
  assert.ok(!txt.includes('super-secret-do-not-leak'));
});
