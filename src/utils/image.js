export function optimizeImage(url) {
  if (!url) return '';

  // AniList CDN already uses Cloudflare and blocks weserv.nl proxy.
  // Returning the original URL directly.
  return url;
}

const TMDB_IMAGE_RE = /^(https:\/\/image\.tmdb\.org\/t\/p\/)(original|w\d+)(\/.+)$/;

// Rewrite a TMDB image URL to a specific size bucket. Non-TMDB URLs and
// empty values pass through unchanged, so callers can use this safely on
// AniList/Kitsu fallbacks and on URLs cached by older app versions.
export function tmdbImageAtSize(url, size) {
  if (!url || typeof url !== 'string') return url || '';
  const match = url.match(TMDB_IMAGE_RE);
  if (!match) return url;
  return `${match[1]}${size}${match[3]}`;
}

// Build a responsive srcSet for a TMDB image. `entries` is a list of
// [sizeBucket, widthDescriptor] pairs, e.g. [['w780', 780], ['original', 2560]].
// Returns undefined for non-TMDB URLs so React omits the attribute and the
// plain `src` is used (no broken candidates for AniList covers).
export function tmdbSrcSet(url, entries) {
  if (!url || typeof url !== 'string' || !TMDB_IMAGE_RE.test(url)) return undefined;
  return entries
    .map(([size, width]) => `${tmdbImageAtSize(url, size)} ${width}w`)
    .join(', ');
}

// Hero backdrop: phones get w780, laptops w1280, large/retina screens the
// original (up to 3840x2160). The 2560w descriptor makes high-DPR screens
// pick the original without forcing it on small screens.
export function heroBackdropSrcSet(url) {
  return tmdbSrcSet(url, [['w780', 780], ['w1280', 1280], ['original', 2560]]);
}

// Hero logo: displayed at most 280px wide, so w500 covers 1x and the
// original covers retina. Old cached w500 URLs are upgraded by rewriting.
export function heroLogoSrcSet(url) {
  return tmdbSrcSet(url, [['w500', 500], ['original', 1000]]);
}

// Card poster: cards render ~150-220px wide; w342/w500 cover normal and
// retina, w780 is the ceiling for large cards / hover zoom.
export function cardPosterSrcSet(url) {
  return tmdbSrcSet(url, [['w342', 342], ['w500', 500], ['w780', 780]]);
}
