import { tmdbJsonResponse, tmdbOptionsResponse } from './_utils.js';

const TMDB_TIMEOUT_MS = 8000;
const ALLOWED_TMDB_PATH_RE = /^(search\/(multi|tv|movie)|(tv|movie)\/\d+\/(images|videos))$/;
const ALLOWED_QUERY_PARAMS = [
  'query',
  'page',
  'language',
  'include_adult',
  'include_image_language',
  'year',
  'first_air_date_year',
];

export function onRequestOptions() {
  return tmdbOptionsResponse();
}

/**
 * Proxy allowlisted TMDB v3 read requests from Cloudflare's edge when direct browser access fails.
 */
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const path = String(url.searchParams.get('path') || '').replace(/^\/+/, '').trim();
  if (!ALLOWED_TMDB_PATH_RE.test(path)) {
    return tmdbJsonResponse({ success: false, message: 'Unsupported TMDB path' }, 400);
  }

  const apiKey = String(
    env?.TMDB_API_KEY || env?.VITE_TMDB_API_KEY || url.searchParams.get('api_key') || '',
  ).trim();
  if (!apiKey) {
    return tmdbJsonResponse({ success: false, message: 'TMDB API key is not configured' }, 503);
  }

  const upstreamParams = new URLSearchParams({ api_key: apiKey });
  for (const key of ALLOWED_QUERY_PARAMS) {
    const val = url.searchParams.get(key);
    if (val !== null && val !== '') upstreamParams.set(key, val);
  }

  try {
    const upstreamUrl = `https://api.themoviedb.org/3/${path}?${upstreamParams.toString()}`;
    const response = await fetch(upstreamUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TMDB_TIMEOUT_MS),
    });

    const bodyText = await response.text();
    let parsed;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      return tmdbJsonResponse({ success: false, message: 'Invalid TMDB response' }, 502);
    }

    return tmdbJsonResponse(
      parsed,
      response.status,
      response.ok ? 'public, max-age=21600' : 'no-store',
    );
  } catch {
    return tmdbJsonResponse({ success: false, message: 'TMDB upstream unavailable' }, 502);
  }
}
