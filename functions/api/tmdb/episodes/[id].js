import { tmdbJsonResponse, tmdbOptionsResponse } from '../_utils.js';

const ANIZIP_TIMEOUT_MS = 8000;

export function onRequestOptions() {
  return tmdbOptionsResponse();
}

/**
 * Fetch TMDB-backed AniZip episode metadata for an AniList series ID.
 */
export async function onRequestGet({ params }) {
  const id = String(params?.id || '').trim();
  if (!/^\d+$/.test(id)) {
    return tmdbJsonResponse({ success: false, message: 'Invalid anime ID', episodes: {} }, 400);
  }

  try {
    const response = await fetch(`https://api.ani.zip/mappings?anilist_id=${encodeURIComponent(id)}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(ANIZIP_TIMEOUT_MS),
    });

    if (!response.ok) {
      return tmdbJsonResponse({ success: false, episodes: {} }, 502);
    }

    const data = await response.json();
    const episodes = data && typeof data.episodes === 'object' && data.episodes !== null ? data.episodes : {};
    return tmdbJsonResponse(
      { success: true, episodes, mappings: data?.mappings || null },
      200,
      'public, max-age=3600',
    );
  } catch {
    return tmdbJsonResponse({ success: false, episodes: {} }, 502);
  }
}
