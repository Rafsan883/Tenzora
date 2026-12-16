import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getBrowseAnime } from "../services/api";
import Navbar from "../components/layout/Navbar";
import Footer from "../components/layout/Footer";
import AnimeCard from "../components/common/AnimeCard";
import SkeletonCard from "../components/common/SkeletonCard";
import { Search, ChevronDown, Check, X, RefreshCw, Trash2, AlertTriangle, LayoutGrid, List, Film, Calendar, Clock, TrendingUp, Filter, RotateCcw } from "lucide-react";
import { ALL_GENRES, GENRE_MAP } from "../constants/genres";
import Pagination from "../components/common/Pagination";
import { parseSearchQuery, serializeSearchQuery } from "../utils/searchQueryParser";
import { searchStateToBrowseVariables } from "../utils/searchQueryAdapter";
import { useAuth } from "../hooks/useAuth";
import { useUserList } from "../context/UserListContext";
import { animeIdentity, matchesAnime } from "../utils/animeIdentity";

/* Browse — Senpaiflix-style filter panel, TenZora logic/cards/navbar unchanged.
   Logic map: URL params -> parseSearchQuery -> filters -> searchStateToBrowseVariables
   -> getBrowseAnime -> client filters (genre include/exclude, country, my-list, dub)
   -> AnimeCard grid / list -> Pagination. Search input debounces 600ms into ?search. */

const SORTS = [
  { label: "Most Popular", value: "POPULARITY_DESC" },
  { label: "Highest Rated", value: "SCORE_DESC" },
  { label: "Trending Now", value: "TRENDING_DESC" },
  { label: "Latest Release", value: "START_DATE_DESC" },
  { label: "Recently Updated", value: "UPDATED_AT_DESC" },
];
const FORMATS = [
  { label: "All formats", value: "" },
  { label: "TV Series", value: "TV" },
  { label: "Movie", value: "MOVIE" },
  { label: "OVA", value: "OVA" },
  { label: "ONA", value: "ONA" },
  { label: "Special", value: "SPECIAL" },
];
const SEASONS = ["WINTER", "SPRING", "SUMMER", "FALL"];
const STATUSES = [
  { label: "Any status", value: "" },
  { label: "Releasing", value: "RELEASING" },
  { label: "Finished", value: "FINISHED" },
  { label: "Upcoming", value: "NOT_YET_RELEASED" },
];

function Field({ icon: Icon, label, children }) {
  return (
    <label className="block min-w-0">
      <span className="mb-2 flex items-center gap-2 text-[13px] font-medium text-white/50">
        <Icon size={16} className="shrink-0" /> {label}
      </span>
      <span className="relative block">
        {children}
        <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-white/45" />
      </span>
    </label>
  );
}
const selectCls = "h-[52px] w-full cursor-pointer appearance-none rounded-[14px] border border-[#2c2c2c] bg-[#1a1a1a] px-4 pr-10 text-[15px] font-medium text-white outline-none transition-colors hover:border-[#3a3a3a] focus:border-[#ffc21c]/60";

export default function Browse() {
  const { t } = useTranslation();
  const { globalWatchlist } = useAuth();
  const { list } = useUserList();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useState(() => localStorage.getItem("browse-view") || "grid");
  const [genresOpen, setGenresOpen] = useState(true);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  const filters = useMemo(() => {
    const parsed = parseSearchQuery(searchParams);
    const v = parsed.filters;
    return {
      search: parsed.text,
      include: v.genre || [],
      exclude: v.exclude || [],
      formats: v.format || [],
      status: v.status || "",
      sort: v.sort || "START_DATE_DESC",
      year: v.year || "",
      season: v.season || "",
      country: v.country || [],
      rating: v.rating || "",
      language: v.language || [],
      excludeMyList: v.onList === "false",
      isAdult: v.isAdult === "true",
      page: parseInt(v.page || "1", 10),
    };
  }, [searchParams]);

  useEffect(() => {
    const canonical = serializeSearchQuery(parseSearchQuery(searchParams));
    if (canonical !== searchParams.toString()) setSearchParams(canonical, { replace: true });
  }, [searchParams, setSearchParams]);

  const [searchInput, setSearchInput] = useState(filters.search);
  const [prevSearch, setPrevSearch] = useState(filters.search);
  if (filters.search !== prevSearch) { setPrevSearch(filters.search); setSearchInput(filters.search); }

  const consecutiveEmptyPages = useRef(0);
  useEffect(() => { const id = setTimeout(() => setIsLoaded(true), 100); return () => clearTimeout(id); }, []);
  useEffect(() => { localStorage.setItem("browse-view", view); }, [view]);

  useEffect(() => {
    if (searchInput === filters.search) return;
    const id = setTimeout(() => {
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        if (!searchInput) next.delete("search"); else next.set("search", searchInput);
        next.set("page", "1");
        return next;
      }, { replace: true });
    }, 600);
    return () => clearTimeout(id);
  }, [searchInput, filters.search, setSearchParams]);

  const handlePageChange = useCallback((newPage) => {
    setSearchParams(prev => { const next = new URLSearchParams(prev); next.set("page", String(newPage)); return next; });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [setSearchParams]);

  const queryData = useMemo(() => ({
    vars: searchStateToBrowseVariables(parseSearchQuery(searchParams)),
    lang: filters.language,
  }), [filters.language, searchParams]);

  const { data: result = { media: [], pageInfo: { total: 0 } }, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["browse", queryData],
    queryFn: ({ signal }) => getBrowseAnime(queryData.vars, signal),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 5,
  });

  const animeList = useMemo(() => (result.media || []).filter(anime => {
    const labels = [...(anime.genres || []), ...(anime.tags || []).map(x => x.name)];
    const hit = g => labels.includes(GENRE_MAP[g] || g) || labels.includes(g);
    if (filters.exclude.some(hit)) return false;
    if (filters.include.length && !filters.include.some(hit)) return false;
    if (filters.country.length && !filters.country.includes(anime.countryOfOrigin || "")) return false;
    if (filters.excludeMyList && [...globalWatchlist, ...list].some(i => matchesAnime(i, animeIdentity(anime)))) return false;
    if (filters.language.length === 1 && filters.language[0] === "DUB" && !anime.characters?.edges?.some(e => e.voiceActors?.length)) return false;
    return true;
  }), [result.media, filters, globalWatchlist, list]);

  const hasNextPage = result.pageInfo?.hasNextPage || false;
  useEffect(() => {
    if (isLoading || isFetching) return;
    if (animeList.length > 0) { consecutiveEmptyPages.current = 0; return; }
    if (hasNextPage && consecutiveEmptyPages.current < 3) {
      consecutiveEmptyPages.current += 1;
      const id = setTimeout(() => handlePageChange(filters.page + 1), 200);
      return () => clearTimeout(id);
    }
  }, [animeList.length, isLoading, isFetching, hasNextPage, filters.page, handlePageChange]);

  const setSingle = (key, value) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    if (!value) next.delete(key); else next.set(key, value);
    next.set("page", "1");
    return next;
  });
  const toggleMulti = (key, value) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    const cur = next.getAll(key);
    const upd = cur.includes(value) ? cur.filter(x => x !== value) : [...cur, value];
    next.delete(key); upd.forEach(x => next.append(key, x));
    next.set("page", "1");
    return next;
  });
  const toggleGenre = (genre) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    const inc = next.get("genre")?.split(",").filter(Boolean) || [];
    const exc = next.get("exclude")?.split(",").filter(Boolean) || [];
    if (inc.includes(genre)) {
      const n = inc.filter(g => g !== genre);
      if (n.length) next.set("genre", n.join(",")); else next.delete("genre");
      next.set("exclude", [...exc, genre].join(","));
    } else if (exc.includes(genre)) {
      const n = exc.filter(g => g !== genre);
      if (n.length) next.set("exclude", n.join(",")); else next.delete("exclude");
    } else next.set("genre", [...inc, genre].join(","));
    next.set("page", "1");
    return next;
  });
  const handleReset = () => {
    setIsResetting(true);
    setSearchParams(new URLSearchParams());
    setSearchInput("");
    setTimeout(() => setIsResetting(false), 600);
  };

  const activeCount = filters.include.length + filters.exclude.length + filters.formats.length +
    (filters.status ? 1 : 0) + (filters.year ? 1 : 0) + (filters.season ? 1 : 0) +
    filters.country.length + filters.language.length + (filters.excludeMyList ? 1 : 0) + (filters.isAdult ? 1 : 0);

  return (
    <div className="min-h-screen bg-[#0a0a0a] font-sans text-white">
      <Navbar />
      <main className="mx-auto max-w-[1720px] px-3 pb-16 pt-20 md:px-8 md:pt-24">
        {/* Title + view toggle */}
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-[32px] font-semibold leading-tight md:text-[36px]">Discover</h2>
            <p className="mt-1 text-[14px] text-white/45">{animeList.length} titles loaded</p>
          </div>
          <div className="flex shrink-0 rounded-[14px] border border-[#262626] bg-[#171717] p-1">
            {[["grid", LayoutGrid], ["list", List]].map(([v, Icon]) => (
              <button key={v} type="button" aria-label={v} onClick={() => setView(v)}
                className={`flex h-10 w-11 items-center justify-center rounded-[11px] transition-colors ${view === v ? "bg-[#2a2a2a] text-white" : "text-white/45 hover:text-white"}`}>
                <Icon size={18} />
              </button>
            ))}
          </div>
        </div>

        {activeCount > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-2 rounded-full border border-[#333] bg-[#1c1c1c] px-3.5 py-1.5 text-[13px] font-medium">
              {activeCount} filter{activeCount > 1 ? "s" : ""} applied
              <button type="button" onClick={handleReset} aria-label="Clear all"><X size={13} /></button>
            </span>
            <button type="button" onClick={handleReset} className="text-[13px] font-medium text-white/45 hover:text-white">Clear all</button>
          </div>
        )}

        {/* Filter panel */}
        <section className="mb-8 rounded-[18px] border border-[#262626] bg-[#101010] p-4 md:p-6">
          <div className="relative mb-5 flex h-[52px] items-center rounded-[14px] border border-[#2c2c2c] bg-[#1a1a1a]">
            <Search className="ml-4 mr-3 h-[18px] w-[18px] shrink-0 text-white/40" />
            <input type="text" placeholder={t("browse.placeholder")} value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              className="h-full w-full bg-transparent pr-10 text-[15px] font-medium text-white outline-none placeholder:text-white/40" />
            {searchInput && (
              <button type="button" onClick={() => setSearchInput("")} className="absolute right-3 flex h-6 w-6 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"><X size={13} /></button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 md:gap-[18px] lg:grid-cols-4">
            <Field icon={Film} label="Format">
              <select className={selectCls} value={filters.formats[0] || ""}
                onChange={e => setSearchParams(prev => { const n = new URLSearchParams(prev); n.delete("format"); if (e.target.value) n.append("format", e.target.value); n.set("page", "1"); return n; })}>
                {FORMATS.map(o => <option key={o.value} value={o.value} className="bg-[#141414]">{o.label}</option>)}
              </select>
            </Field>
            <Field icon={Calendar} label="Season">
              <select className={selectCls} value={filters.season} onChange={e => setSingle("season", e.target.value)}>
                <option value="" className="bg-[#141414]">All seasons</option>
                {SEASONS.map(s => <option key={s} value={s} className="bg-[#141414]">{s[0] + s.slice(1).toLowerCase()}</option>)}
              </select>
            </Field>
            <Field icon={Clock} label="Year">
              <select className={selectCls} value={filters.year} onChange={e => setSingle("year", e.target.value)}>
                <option value="" className="bg-[#141414]">All years</option>
                {Array.from({ length: 45 }, (_, i) => 2026 - i).map(y => <option key={y} value={y} className="bg-[#141414]">{y}</option>)}
              </select>
            </Field>
            <Field icon={TrendingUp} label="Sort by">
              <select className={selectCls} value={filters.sort} onChange={e => setSingle("sort", e.target.value)}>
                {SORTS.map(o => <option key={o.value} value={o.value} className="bg-[#141414]">{o.label}</option>)}
              </select>
            </Field>
          </div>

          <div className="my-5 border-t border-[#232323]" />

          <button type="button" onClick={() => setGenresOpen(o => !o)} className="flex w-full items-center gap-2 text-left text-[14px] font-medium text-white/55 hover:text-white">
            <Filter size={16} /> Genres
            {filters.include.length > 0 && <span className="text-[#ffc21c]">({filters.include.length})</span>}
            <ChevronDown size={15} className={`ml-auto transition-transform ${genresOpen ? "rotate-180" : ""}`} />
          </button>
          {genresOpen && (
            <div className="mt-4 flex flex-wrap gap-2 md:gap-2.5">
              {ALL_GENRES.map(g => {
                const inc = filters.include.includes(g);
                const exc = filters.exclude.includes(g);
                return (
                  <button key={g} type="button" onClick={() => toggleGenre(g)}
                    className={`flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors md:text-[14px] ${
                      inc ? "border-[#ffc21c] bg-[#ffc21c] font-semibold text-black"
                        : exc ? "border-red-500/40 bg-red-500/10 text-red-300 line-through"
                        : "border-[#333] bg-[#151515] text-white/80 hover:border-white/40 hover:text-white"}`}>
                    {g}{inc && <Check size={13} />}{exc && <X size={13} />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="my-5 border-t border-[#232323]" />

          {/* Extra TenZora filters kept: status / country / language / my-list */}
          <div className="grid grid-cols-2 gap-3 md:gap-[18px] lg:grid-cols-4">
            <Field icon={Clock} label="Status">
              <select className={selectCls} value={filters.status} onChange={e => setSingle("status", e.target.value)}>
                {STATUSES.map(o => <option key={o.value} value={o.value} className="bg-[#141414]">{o.label}</option>)}
              </select>
            </Field>
            <div>
              <span className="mb-2 block text-[13px] font-medium text-white/50">Country</span>
              <div className="flex h-[52px] items-center gap-2">
                {[["China", "CN"], ["Japan", "JP"]].map(([label, v]) => (
                  <button key={v} type="button" onClick={() => toggleMulti("country", v)}
                    className={`h-10 flex-1 rounded-full border text-[13px] font-medium ${filters.country.includes(v) ? "border-[#ffc21c] bg-[#ffc21c] font-semibold text-black" : "border-[#333] bg-[#151515] text-white/75 hover:text-white"}`}>{label}</button>
                ))}
              </div>
            </div>
            <div>
              <span className="mb-2 block text-[13px] font-medium text-white/50">Language</span>
              <div className="flex h-[52px] items-center gap-2">
                {[["Sub", "SUB"], ["Dub", "DUB"]].map(([label, v]) => (
                  <button key={v} type="button" onClick={() => toggleMulti("language", v)}
                    className={`h-10 flex-1 rounded-full border text-[13px] font-medium ${filters.language.includes(v) ? "border-[#ffc21c] bg-[#ffc21c] font-semibold text-black" : "border-[#333] bg-[#151515] text-white/75 hover:text-white"}`}>{label}</button>
                ))}
              </div>
            </div>
            <div>
              <span className="mb-2 block text-[13px] font-medium text-white/50">My list</span>
              <button type="button" onClick={() => setSingle("onList", filters.excludeMyList ? "" : "false")}
                className={`h-10 w-full rounded-full border text-[13px] font-medium ${filters.excludeMyList ? "border-[#ffc21c] bg-[#ffc21c] font-semibold text-black" : "border-[#333] bg-[#151515] text-white/75 hover:text-white"}`}>
                Exclude my list
              </button>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => setSingle("isAdult", filters.isAdult ? "" : "true")} className="flex items-center gap-2.5 text-[14px] font-medium text-white/60 hover:text-white">
              <span className={`flex h-5 w-5 items-center justify-center rounded border ${filters.isAdult ? "border-[#ffc21c] bg-[#ffc21c] text-black" : "border-white/30 bg-white/10"}`}>
                {filters.isAdult && <Check size={13} strokeWidth={3} />}
              </span>
              Include 18+ content
            </button>
            <div className="ml-auto flex items-center gap-4">
              <button type="button" onClick={handleReset} className="flex items-center gap-2 text-[14px] font-medium text-white/50 hover:text-white">
                <RotateCcw size={15} className={isResetting ? "animate-spin" : ""} /> Reset
              </button>
              <button type="button" onClick={() => refetch()}
                className="flex h-[52px] items-center gap-2.5 rounded-[14px] bg-[#ffc21c] px-7 text-[15px] font-semibold text-black transition-transform active:scale-95">
                <Search size={17} /> Search
                {isFetching && <RefreshCw size={15} className="animate-spin" />}
              </button>
            </div>
          </div>
        </section>

        {/* Results — current TenZora cards untouched */}
        <div className="relative min-h-[500px]">
          {result.isJikanFallback && (
            <div className="mb-6 flex items-center gap-4 rounded-xl border border-orange-500/20 bg-orange-500/10 p-4">
              <AlertTriangle className="shrink-0 text-orange-500" size={20} />
              <div>
                <h4 className="text-[13px] font-bold uppercase tracking-wider text-orange-500">{t("browse.degraded")}</h4>
                <p className="text-xs font-medium text-orange-500/80">{t("browse.degradedDesc")}</p>
              </div>
            </div>
          )}

          {(isLoading || (isFetching && animeList.length === 0)) ? (
            <div className="grid grid-cols-2 gap-x-5 gap-y-10 opacity-40 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {Array.from({ length: 32 }).map((_, i) => <SkeletonCard key={i} />)}
            </div>
          ) : animeList.length > 0 ? (
            view === "grid" ? (
              <div className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {animeList.map(anime => (
                  <div key={anime.id} className="relative min-w-0 text-center [&_h3]:!text-center">
                    <AnimeCard anime={anime} variant="anixo" />
                    {anime.episodes && (
                      <span className="pointer-events-none absolute bottom-[54px] left-2 z-20 border border-white/15 bg-black/85 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white/85">EP {anime.episodes}</span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {animeList.map(anime => (
                  <div key={anime.id} className="flex gap-4 rounded-[16px] border border-[#262626] bg-[#101010] p-4 md:gap-6 md:p-6">
                    <div className="w-[104px] shrink-0 md:w-[144px]"><AnimeCard anime={anime} variant="anixo" /></div>
                    <div className="min-w-0 py-1">
                      <h3 className="truncate text-[18px] font-semibold md:text-[22px]">{anime.title?.english || anime.title?.romaji || anime.title?.native}</h3>
                      {anime.title?.native && <p className="mt-1 truncate text-[13px] text-white/40">{anime.title.native}</p>}
                      {anime.description && <p className="mt-3 line-clamp-3 text-[14px] leading-relaxed text-white/55">{anime.description.replace(/<[^>]*>/g, "")}</p>}
                      <p className="mt-3 text-[12px] font-medium uppercase tracking-wider text-white/40">{[anime.format, anime.status?.replaceAll("_", " "), anime.seasonYear].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="flex flex-col items-center justify-center py-40 text-center">
              <div className="mb-8 flex h-24 w-24 items-center justify-center rounded-full bg-white/5"><Search size={30} className="text-white/15" /></div>
              <h3 className="mb-3 text-3xl font-bold">{t("browse.noResults")}</h3>
              <p className="mb-10 max-w-sm text-sm font-medium text-white/40">{t("browse.noResultsDesc")}</p>
              <button onClick={handleReset} className="flex items-center gap-2 rounded-[14px] bg-[#ffc21c] px-8 py-3.5 text-[13px] font-bold uppercase tracking-[0.2em] text-black active:scale-95">
                <Trash2 size={14} /> {t("browse.clearFilters")}
              </button>
            </div>
          )}
        </div>

        {(result.pageInfo?.lastPage > 1 || result.pageInfo?.hasNextPage) && (
          <div className={`mb-10 mt-20 transition-opacity duration-700 ${isLoaded ? "opacity-100" : "opacity-0"}`}>
            <Pagination currentPage={filters.page}
              totalPages={Math.min(result.pageInfo?.lastPage || filters.page + 1, Math.floor(5000 / (filters.search ? 50 : 30)))}
              onPageChange={handlePageChange} />
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
