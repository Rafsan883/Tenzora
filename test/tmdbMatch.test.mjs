import test from "node:test";
import assert from "node:assert/strict";
import { pickTmdbAnimeMatch, scoreTmdbAnimeCandidate } from "../src/utils/tmdbMatch.js";

// Mocked TMDB /search/multi results, live-action remake ranked first
// (the One Piece hero bug: anime logo over a live-action backdrop).
const tv = (id, name, date, genres, lang, country, popularity = 50) => ({
  id, media_type: "tv", name, original_name: name, first_air_date: date,
  genre_ids: genres, original_language: lang, origin_country: country,
  popularity, backdrop_path: `/b${id}.jpg`, poster_path: `/p${id}.jpg`,
});
const movie = (id, title, date, genres, lang, country, popularity = 50) => ({
  id, media_type: "movie", title, original_title: title, release_date: date,
  genre_ids: genres, original_language: lang, origin_country: country,
  popularity, backdrop_path: `/b${id}.jpg`, poster_path: `/p${id}.jpg`,
});

const cases = [
  ["One Piece", 1999, "TV",
    tv(111110, "One Piece", "2023-08-31", [10759, 18], "en", ["US"], 300),
    tv(37854, "One Piece", "1999-10-20", [16, 10759], "ja", ["JP"], 200)],
  ["Death Note", 2006, "TV",
    movie(396535, "Death Note", "2017-08-25", [27, 53], "en", ["US"], 80),
    tv(13916, "Death Note", "2006-10-04", [16, 9648], "ja", ["JP"], 90)],
  ["Cowboy Bebop", 1998, "TV",
    tv(105009, "Cowboy Bebop", "2021-11-19", [10759, 18], "en", ["US"], 60),
    tv(30991, "Cowboy Bebop", "1998-04-03", [16, 10765], "ja", ["JP"], 70)],
  ["Yu Yu Hakusho", 1992, "TV",
    tv(222766, "Yu Yu Hakusho", "2023-12-14", [10759, 18], "ja", ["JP"], 40),
    tv(45782, "Yu Yu Hakusho", "1992-10-10", [16, 10759], "ja", ["JP"], 45)],
  ["Rurouni Kenshin", 1996, "TV",
    movie(118862, "Rurouni Kenshin", "2012-08-25", [28, 18], "ja", ["JP"], 35),
    tv(12609, "Rurouni Kenshin", "1996-01-10", [16, 10759], "ja", ["JP"], 40)],
];

for (const [title, year, format, liveAction, anime] of cases) {
  test(`${title}: anime beats live-action remake ranked first`, () => {
    const ctx = { titles: [title], year, format };
    const pick = pickTmdbAnimeMatch([liveAction, anime], ctx, { require: "backdrop" });
    assert.equal(pick.id, anime.id);
    assert.equal(scoreTmdbAnimeCandidate(liveAction, ctx), -Infinity);
  });
}

test("only live-action available -> null (AniList fallback, no wrong art)", () => {
  const live = tv(111110, "One Piece", "2023-08-31", [10759], "en", ["US"], 300);
  assert.equal(pickTmdbAnimeMatch([live], { titles: ["One Piece"], year: 1999, format: "TV" }), null);
});

test("later season year still matches the original show", () => {
  const show = tv(73223, "Black Clover", "2017-10-03", [16, 10759], "ja", ["JP"], 80);
  const pick = pickTmdbAnimeMatch([show], { titles: ["Black Clover"], year: 2026, format: "TV" });
  assert.equal(pick.id, 73223);
});

test("anime movie prefers movie entry over TV entry", () => {
  const film = movie(1311031, "Demon Slayer: Kimetsu no Yaiba Infinity Castle", "2025-07-18", [16, 28], "ja", ["JP"], 120);
  const show = tv(85937, "Demon Slayer: Kimetsu no Yaiba", "2019-04-06", [16, 10759], "ja", ["JP"], 150);
  const pick = pickTmdbAnimeMatch([show, film],
    { titles: ["Demon Slayer: Kimetsu no Yaiba Infinity Castle"], year: 2025, format: "MOVIE" });
  assert.equal(pick.id, 1311031);
});

test("western animation still matches (Avatar)", () => {
  const show = tv(246, "Avatar: The Last Airbender", "2005-02-21", [16, 10759], "en", ["US"], 90);
  const live = tv(123542, "Avatar: The Last Airbender", "2024-02-22", [10765, 18], "en", ["US"], 110);
  const pick = pickTmdbAnimeMatch([live, show],
    { titles: ["Avatar: The Last Airbender"], year: 2005, format: "TV" });
  assert.equal(pick.id, 246);
});

test("missing backdrop is skipped when backdrop required", () => {
  const noBackdrop = { ...tv(37854, "One Piece", "1999-10-20", [16], "ja", ["JP"]), backdrop_path: null };
  assert.equal(pickTmdbAnimeMatch([noBackdrop], { titles: ["One Piece"], year: 1999, format: "TV" }, { require: "backdrop" }), null);
  assert.equal(pickTmdbAnimeMatch([noBackdrop], { titles: ["One Piece"], year: 1999, format: "TV" }, { require: "poster" }).id, 37854);
});

test("person results and empty input are ignored", () => {
  assert.equal(pickTmdbAnimeMatch([{ id: 1, media_type: "person", name: "One Piece" }], { titles: ["One Piece"] }), null);
  assert.equal(pickTmdbAnimeMatch([], { titles: ["One Piece"] }), null);
  assert.equal(pickTmdbAnimeMatch(null, { titles: ["One Piece"] }), null);
});

import { pickTmdbBackdrop } from "../src/utils/tmdbMatch.js";
test("best-voted neutral backdrop beats pale primary collage", () => {
  const backs = [
    { file_path: "/collage.jpg", width: 3840, iso_639_1: null, vote_average: 6.3, vote_count: 8 },
    { file_path: "/crew.jpg", width: 2478, iso_639_1: null, vote_average: 5.0, vote_count: 40 },
    { file_path: "/small.jpg", width: 780, iso_639_1: null, vote_average: 9, vote_count: 99 },
  ];
  assert.equal(pickTmdbBackdrop(backs, "/fallback.jpg"), "/crew.jpg");
  assert.equal(pickTmdbBackdrop([], "/fallback.jpg"), "/fallback.jpg");
  assert.equal(pickTmdbBackdrop(null, "/fallback.jpg"), "/fallback.jpg");
});
