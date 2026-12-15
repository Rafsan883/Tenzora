export const TMDB_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

/**
 * Return a CORS-enabled JSON response with explicit cache headers.
 */
export function tmdbJsonResponse(body, status = 200, cacheControl = 'no-store') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'Cache-Control': cacheControl,
      ...TMDB_CORS_HEADERS,
    },
  });
}

/**
 * Respond to browser CORS preflight checks for TMDB helper routes.
 */
export function tmdbOptionsResponse() {
  return new Response(null, {
    status: 204,
    headers: {
      ...TMDB_CORS_HEADERS,
      'Access-Control-Max-Age': '86400',
    },
  });
}
