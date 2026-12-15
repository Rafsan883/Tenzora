// TMDB anime matching.
//
// TenZora titles come from AniList, so every TMDB result must be the
// ANIMATED entry. A plain "first search result" pick breaks on titles
// that also have a live-action remake (One Piece, Death Note, Cowboy
// Bebop, Yu Yu Hakusho, Rurouni Kenshin, ...): TMDB often ranks the
// live-action version first, and its backdrop/poster/logo then shows
// on the anime page. Score every candidate instead and reject
// anything that does not look like the anime; callers fall back to
// AniList art when this returns null, which is always better than a
// live-action image.

export const TMDB_ANIMATION_GENRE_ID = 16;

// Minimum score for a candidate to be accepted as the anime.
export const TMDB_MATCH_MIN_SCORE = 80;

export function normalizeTmdbTitle(value) {
  if (typeof value !== "string") return "";
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(season|part|cour)\s*\d+\b/g, " ")
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function candidateTitles(result) {
  return [result?.name, result?.title, result?.original_name, result?.original_title]
    .filter((t) => typeof t === "string" && t.trim());
}

function resultYear(result) {
  const date = result?.first_air_date || result?.release_date || "";
  const year = Number.parseInt(String(date).slice(0, 4), 10);
  return Number.isFinite(year) && year > 1900 ? year : null;
}

// context: { titles: string[], year?: number, format?: string,
//            countryOfOrigin?: string }
// Returns a numeric score; higher is a better anime match.
export function scoreTmdbAnimeCandidate(result, context = {}) {
  if (!result || (result.media_type !== "tv" && result.media_type !== "movie")) {
    return -Infinity;
  }

  const titles = (context.titles || []).map(normalizeTmdbTitle).filter(Boolean);
  const names = candidateTitles(result).map(normalizeTmdbTitle).filter(Boolean);
  const isAnimation = Array.isArray(result.genre_ids)
    && result.genre_ids.includes(TMDB_ANIMATION_GENRE_ID);
  const year = resultYear(result);
  const wantedYear = Number(context.year) || null;
  const yearDiff = year && wantedYear ? Math.abs(year - wantedYear) : null;
  const exactTitle = titles.some((t) => names.includes(t));
  const lang = result.original_language || "";
  const countries = Array.isArray(result.origin_country) ? result.origin_country : [];

  // Hard gate: without the Animation genre, only accept an exact-title,
  // exact-year Japanese/Chinese/Korean entry (a few anime entries on
  // TMDB are missing genre data). A live-action remake fails this:
  // wrong year, usually English/US. Returning no match is fine --
  // AniList art is the fallback.
  if (!isAnimation) {
    const plausibleAnime = exactTitle
      && yearDiff !== null && yearDiff <= 1
      && ["ja", "zh", "ko"].includes(lang);
    if (!plausibleAnime) return -Infinity;
  }

  let score = 0;
  if (isAnimation) score += 100;

  if (exactTitle) {
    score += 60;
  } else if (titles.some((t) => names.some((n) => n.startsWith(t) || t.startsWith(n)))) {
    score += 25;
  } else {
    const wanted = new Set(titles.flatMap((t) => t.split(" ")));
    const overlap = names.some((n) => n.split(" ").some((w) => w.length > 2 && wanted.has(w)));
    if (overlap) score += 10;
    else score -= 40;
  }

  if (yearDiff !== null) {
    if (yearDiff === 0) score += 50;
    else if (yearDiff === 1) score += 35;
    else if (yearDiff === 2) score += 15;
    else if (yearDiff > 5) score -= 60;
    // 3-5 years: no points either way. Later seasons of a long-running
    // show legitimately differ from the TMDB show's first-air year.
  }

  if (lang === "ja") score += 30;
  else if (lang === "zh" || lang === "ko") score += 15;
  else if (lang === "en" && !countries.includes("JP")) score -= 20;

  if (countries.includes("JP")) score += 30;
  else if (countries.includes("CN") || countries.includes("KR")) score += 10;
  else if (countries.includes("US")) score -= 25;

  const format = String(context.format || "").toUpperCase();
  if (format === "MOVIE") score += result.media_type === "movie" ? 30 : -10;
  else if (["TV", "TV_SHORT", "ONA", "OVA", "SPECIAL"].includes(format)) {
    score += result.media_type === "tv" ? 20 : -5;
  }

  // Popularity only breaks ties between otherwise-equal matches.
  const popularity = Number(result.popularity) || 0;
  score += Math.min(10, Math.log10(popularity + 1) * 3);

  return score;
}

// Pick the best anime match from TMDB search results.
// options.require: "backdrop" | "poster" | null -- image the caller needs.
export function pickTmdbAnimeMatch(results, context = {}, options = {}) {
  if (!Array.isArray(results)) return null;
  let best = null;
  let bestScore = -Infinity;
  for (const result of results) {
    if (options.require === "backdrop" && !result?.backdrop_path) continue;
    if (options.require === "poster" && !result?.poster_path) continue;
    const score = scoreTmdbAnimeCandidate(result, context);
    if (score > bestScore) {
      best = result;
      bestScore = score;
    }
  }
  return bestScore >= TMDB_MATCH_MIN_SCORE ? best : null;
}

// Choose the hero backdrop from a matched entry's /images backdrops.
// The search result's backdrop_path is TMDB's current primary image,
// which is not always a good hero (One Piece's is a pale parchment
// collage that washes out hero text). Prefer language-neutral,
// high-resolution backdrops the community actually voted for.
export function pickTmdbBackdrop(backdrops, fallbackPath = null) {
  if (!Array.isArray(backdrops) || backdrops.length === 0) return fallbackPath;
  const usable = backdrops.filter((b) => b?.file_path && (b.width || 0) >= 1280);
  if (usable.length === 0) return fallbackPath;
  const score = (b) => {
    let s = 0;
    if (!b.iso_639_1) s += 20;
    else if (b.iso_639_1 === "en" || b.iso_639_1 === "ja") s += 5;
    else s -= 20;
    s += Math.min(40, (b.vote_count || 0) * 2);
    s += (b.vote_average || 0) * 4;
    s += Math.min(15, ((b.width || 0) / 3840) * 15);
    return s;
  };
  return [...usable].sort((a, b) => score(b) - score(a))[0].file_path;
}
