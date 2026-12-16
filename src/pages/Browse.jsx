import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getBrowseAnime } from "../services/api";
import Navbar from "../components/layout/Navbar";
import Footer from "../components/layout/Footer";
import AnimeCard from "../components/common/AnimeCard";
import SkeletonCard from "../components/common/SkeletonCard";
import { Search, ChevronDown, Check, X, RefreshCw, Trash2, ArrowRight, AlertTriangle } from "lucide-react";
import { ALL_GENRES, GENRE_MAP } from "../constants/genres";
import Pagination from "../components/common/Pagination";
import { parseSearchQuery, serializeSearchQuery } from "../utils/searchQueryParser";
import { searchStateToBrowseVariables } from "../utils/searchQueryAdapter";
import { useAuth } from '../hooks/useAuth';
import { useUserList } from '../context/UserListContext';
import { animeIdentity, matchesAnime } from '../utils/animeIdentity';


export default function Browse() {
  const { t } = useTranslation();
  const { globalWatchlist } = useAuth();
  const { list } = useUserList();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openDropdown, setOpenDropdown] = useState(null);

  useEffect(() => {
    if (!openDropdown) return;
    const onDown = (e) => {
      if (!e.target.closest('[data-browse-filter]')) setOpenDropdown(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openDropdown]);
  const [isLoaded, setIsLoaded] = useState(false);

  const displayGenres = ALL_GENRES;

  // 1. Filter derivation from URL
  const filters = useMemo(() => {
    const parsed = parseSearchQuery(searchParams);
    const values = parsed.filters;
    const include = values.genre || [];
    const exclude = values.exclude || [];

    return {
      search: parsed.text,
      include,
      exclude,
      genres: include,
      formats: values.format || [],
      status: values.status || "",
      sort: values.sort || "START_DATE_DESC",
      year: values.year || "",
      season: values.season || "",
      country: values.country || [],
      rating: values.rating || "",
      language: values.language || [],
      excludeMyList: values.onList === "false",
      isAdult: values.isAdult === "true",
      page: parseInt(values.page || "1", 10),
    };
  }, [searchParams]);

  // Normalize recognized query state without creating a history entry.
  useEffect(() => {
    const parsed = parseSearchQuery(searchParams);
    const canonical = serializeSearchQuery(parsed);
    if (canonical !== searchParams.toString()) setSearchParams(canonical, { replace: true });
  }, [searchParams, setSearchParams]);

  const [searchInput, setSearchInput] = useState(filters.search);
  const [prevFiltersSearch, setPrevFiltersSearch] = useState(filters.search);

  // Sync search input if URL changes (e.g. back button), doing it during render to avoid cascading effects
  if (filters.search !== prevFiltersSearch) {
    setPrevFiltersSearch(filters.search);
    setSearchInput(filters.search);
  }
  const consecutiveEmptyPages = useRef(0);
  const isAutoPaging = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsLoaded(true), 100);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (searchInput === filters.search) return;
    const timer = setTimeout(() => {
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        if (!searchInput) next.delete("search");
        else next.set("search", searchInput);
        next.set("page", "1");
        return next;
      }, { replace: true });
    }, 600);
    return () => clearTimeout(timer);
  }, [searchInput, filters.search, setSearchParams]);

  const handlePageChange = useCallback((newPage) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.set("page", newPage.toString());
      return next;
    });
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [setSearchParams]);
  const queryData = useMemo(() => {
    const parsed = parseSearchQuery(searchParams);
    const vars = searchStateToBrowseVariables(parsed);
    return { vars, lang: filters.language };
  }, [filters.language, searchParams]);

  const { data: result = { media: [], pageInfo: { total: 0 } }, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["browse", queryData],
    queryFn: async ({ signal }) => {
      const { vars } = queryData;
      const res = await getBrowseAnime(vars, signal);
      return res;
    },
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 5,
  });

  const animeList = useMemo(() => {
    const rawList = result.media || [];

    return rawList.filter(anime => {
      const allLabels = [...(anime.genres || []), ...(anime.tags || []).map(t => t.name)];

      if (filters.exclude.some(ex => allLabels.includes(Object.prototype.hasOwnProperty.call(GENRE_MAP, ex) ? GENRE_MAP[ex] : ex) || allLabels.includes(ex))) return false;
      if (filters.include.length > 0) {
        if (!filters.include.some(inc => allLabels.includes(Object.prototype.hasOwnProperty.call(GENRE_MAP, inc) ? GENRE_MAP[inc] : inc) || allLabels.includes(inc))) return false;
      }
      if (filters.country.length > 0) {
        const origin = anime.countryOfOrigin || "";
        if (!filters.country.includes(origin)) return false;
      }
      if (filters.excludeMyList && [...globalWatchlist, ...list].some(item => matchesAnime(item, animeIdentity(anime)))) return false;
      if (filters.language.length === 1 && filters.language[0] === 'DUB' && !anime.characters?.edges?.some(edge => edge.voiceActors?.length)) return false;
      return true;
    });
  }, [result.media, filters.include, filters.exclude, filters.country, filters.language, filters.excludeMyList, globalWatchlist, list]);

  const hasNextPage = result.pageInfo?.hasNextPage || false;

  useEffect(() => {
    if (isLoading || isFetching) return;
    if (animeList.length > 0) {
      consecutiveEmptyPages.current = 0;
      isAutoPaging.current = false;
    } else if (hasNextPage) {
      if (consecutiveEmptyPages.current >= 3) {
        isAutoPaging.current = false;
        return;
      }
      consecutiveEmptyPages.current += 1;
      isAutoPaging.current = true;
      const jumpId = setTimeout(() => handlePageChange(filters.page + 1), 200);
      return () => clearTimeout(jumpId);
    }
  }, [animeList.length, isLoading, isFetching, hasNextPage, filters.page, handlePageChange]);

  const toggleGenre = (genre) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      const include = next.get("genre")?.split(",").filter(Boolean) || [];
      const exclude = next.get("exclude")?.split(",").filter(Boolean) || [];
      if (include.includes(genre)) {
        const nextInclude = include.filter(g => g !== genre);
        if (nextInclude.length > 0) next.set("genre", nextInclude.join(",")); else next.delete("genre");
        next.set("exclude", [...exclude, genre].join(","));
      } else if (exclude.includes(genre)) {
        const nextExclude = exclude.filter(g => g !== genre);
        if (nextExclude.length > 0) next.set("exclude", nextExclude.join(",")); else next.delete("exclude");
      } else {
        next.set("genre", [...include, genre].join(","));
      }
      next.set("page", "1");
      return next;
    });
  };

  const toggleFilter = (key, value) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      const urlKey = (key === "formats") ? "format" : key;
      const current = next.getAll(urlKey);
      const updated = current.includes(value) ? current.filter(v => v !== value) : [...current, value];
      next.delete(urlKey);
      updated.forEach(v => next.append(urlKey, v));
      next.set("page", "1");
      return next;
    });
  };

  const setSingleFilter = (key, value) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (!value) next.delete(key); else next.set(key, value);
      next.set("page", "1");
      return next;
    });
  };

  const [isResetting, setIsResetting] = useState(false);

  const handleReset = () => {
    setIsResetting(true);
    setSearchParams(new URLSearchParams());
    setSearchInput("");
    setOpenDropdown(null);
    setTimeout(() => setIsResetting(false), 600);
  };

  const handleShuffleSort = () => {
    const sorts = ["TRENDING_DESC", "POPULARITY_DESC", "SCORE_DESC", "START_DATE_DESC"];
    const currentIdx = sorts.indexOf(filters.sort);
    const nextSort = sorts[(currentIdx + 1) % sorts.length];
    setSingleFilter("sort", nextSort);
  };

  const dropdownConfigs = [
    {
      label: t('browse.types'),
      key: "types",
      active: filters.formats.length > 0,
      options: [
        { label: t('browse.typesOptions.tv'), value: "TV" },
        { label: t('browse.typesOptions.movie'), value: "MOVIE" },
        { label: t('browse.typesOptions.ova'), value: "OVA" },
        { label: t('browse.typesOptions.ona'), value: "ONA" },
        { label: t('browse.typesOptions.special'), value: "SPECIAL" },
      ],
    },
    {
      label: t('browse.genres'),
      key: "genre",
      active: filters.include.length > 0 || filters.exclude.length > 0,
      options: displayGenres,
    },
    {
      label: t('browse.status'),
      key: "status",
      active: Boolean(filters.status),
      options: [
        { label: t('browse.statusOptions.any'), value: "" },
        { label: t('browse.statusOptions.releasing'), value: "RELEASING" },
        { label: t('browse.statusOptions.finished'), value: "FINISHED" },
        { label: t('browse.statusOptions.upcoming'), value: "NOT_YET_RELEASED" },
      ],
    },
    {
      label: t('browse.advanced'),
      key: "advanced",
      active: Boolean(filters.year || filters.season || filters.rating || filters.country.length || filters.language.length || filters.excludeMyList || filters.isAdult),
    },
  ];

  // Shared panel body so desktop and mobile stay visually identical and never drift.
  const renderDropdownContent = (dd, { isMobile = false } = {}) => {
    if (dd.key === "types" || dd.key === "status") {
      return (
        <div className="flex flex-col gap-1">
          {dd.options.map(opt => {
            const isSelected = dd.key === "types"
              ? filters.formats.includes(opt.value)
              : filters.status === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  if (dd.key === "types") {
                    toggleFilter("format", opt.value);
                  } else {
                    setSingleFilter("status", filters.status === opt.value ? "" : opt.value);
                  }
                  setOpenDropdown(null);
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-[14px] leading-5 transition-all ${
                  isSelected
                    ? "border-white/[0.1] bg-white/[0.1] font-semibold text-white"
                    : "border-transparent font-medium text-white/70 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                <span>{opt.label}</span>
                {isSelected && <Check size={14} className="text-white shrink-0" />}
              </button>
            );
          })}
        </div>
      );
    }

    if (dd.key === "genre") {
      return (
        <div className="space-y-3 p-1">
          <div className={isMobile ? "grid grid-cols-3 gap-2" : "grid grid-cols-5 gap-2"}>
            {dd.options.map(opt => {
              const isIncluded = filters.include.includes(opt);
              const isExcluded = filters.exclude.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleGenre(opt)}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-[13px] leading-5 transition-all ${
                    isIncluded
                      ? "border-white/25 bg-white/[0.14] font-semibold text-white"
                      : isExcluded
                        ? "border-red-500/35 bg-red-500/15 font-medium text-red-300"
                        : "border-white/[0.06] bg-white/[0.025] font-medium text-white/75 hover:border-white/15 hover:bg-white/[0.07] hover:text-white"
                  }`}
                >
                  <span className={`truncate ${isExcluded ? "line-through decoration-red-400" : ""}`}>{opt}</span>
                  {isIncluded && <Check size={12} className="text-white shrink-0 ml-1.5" />}
                  {isExcluded && <X size={12} className="text-red-400 shrink-0 ml-1.5" />}
                </button>
              );
            })}
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3 ${isMobile ? "sticky bottom-0 -mx-1 bg-[rgba(13,14,17,0.94)] px-2 pb-1 backdrop-blur-md" : ""}`}>
            <span className="text-[12px] text-white/40">Click to include, click again to exclude</span>
            <div className="ml-auto flex items-center gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="px-2 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-white/45 hover:text-white transition-colors"
              >
                {t('browse.reset')}
              </button>
              <button
                type="button"
                onClick={() => setOpenDropdown(null)}
                className="rounded-full border border-white/15 bg-white/[0.08] px-5 py-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-white transition-all hover:bg-white/[0.15]"
              >
                {t('browse.close')}
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (dd.key === "advanced") {
      return (
        <div className="w-full space-y-4 p-1.5">
          <div className="grid grid-cols-2 gap-3">
            {["season", "year"].map(key => (
              <div key={key}>
                <label className="mb-1.5 block px-1 text-[11px] font-bold uppercase tracking-[0.18em] text-white/45">
                  {key}
                </label>
                <div className="relative">
                  <select
                    value={filters[key]}
                    onChange={(e) => setSingleFilter(key, e.target.value)}
                    className="h-10 w-full cursor-pointer appearance-none rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 pr-8 text-[13px] font-medium text-white outline-none transition-all hover:bg-white/[0.08]"
                  >
                    <option value="" className="bg-[#0d0e11]">
                      {key === "season" ? t('browse.advancedOptions.season') : t('browse.advancedOptions.year')}
                    </option>
                    {key === "season"
                      ? ["WINTER", "SPRING", "SUMMER", "FALL"].map(s => (
                          <option key={s} value={s} className="bg-[#0d0e11]">{s}</option>
                        ))
                      : Array.from({ length: 45 }, (_, i) => 2026 - i).map(y => (
                          <option key={y} value={y} className="bg-[#0d0e11]">{y}</option>
                        ))}
                  </select>
                  <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-white/45" />
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 pb-1">
            <div className="space-y-2">
              <label className="block px-1 text-[11px] font-bold uppercase tracking-[0.18em] text-white/45">
                {t('browse.country')}
              </label>
              <div className="space-y-2 px-1">
                {[
                  { label: t('browse.countryOptions.china'), v: "CN" },
                  { label: t('browse.countryOptions.japan'), v: "JP" },
                ].map(c => {
                  const checked = filters.country.includes(c.v);
                  return (
                    <button
                      key={c.v}
                      type="button"
                      onClick={() => toggleFilter("country", c.v)}
                      className="group flex w-full items-center gap-2.5 py-0.5 text-left"
                    >
                      <div className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all ${checked ? "border-white bg-white/[0.2] text-white" : "border-white/25 bg-transparent group-hover:border-white/50"}`}>
                        {checked && <Check size={10} strokeWidth={3} />}
                      </div>
                      <span className={`text-[13px] font-medium transition-colors ${checked ? "text-white" : "text-white/70 group-hover:text-white"}`}>
                        {c.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block px-1 text-[11px] font-bold uppercase tracking-[0.18em] text-white/45">
                {t('browse.language')}
              </label>
              <div className="space-y-2 px-1">
                {[
                  { label: t('browse.languageOptions.sub'), v: "SUB" },
                  { label: t('browse.languageOptions.dub'), v: "DUB" },
                ].map(l => {
                  const checked = filters.language.includes(l.v);
                  return (
                    <button
                      key={l.v}
                      type="button"
                      onClick={() => toggleFilter("language", l.v)}
                      className="group flex w-full items-center gap-2.5 py-0.5 text-left"
                    >
                      <div className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all ${checked ? "border-white bg-white/[0.2] text-white" : "border-white/25 bg-transparent group-hover:border-white/50"}`}>
                        {checked && <Check size={10} strokeWidth={3} />}
                      </div>
                      <span className={`text-[13px] font-medium transition-colors ${checked ? "text-white" : "text-white/70 group-hover:text-white"}`}>
                        {l.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={() => setSingleFilter("onList", filters.excludeMyList ? "" : "false")}
                className="group flex items-center gap-2 py-0.5 text-left"
              >
                <div className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all ${filters.excludeMyList ? "border-white bg-white/[0.2] text-white" : "border-white/25 bg-transparent group-hover:border-white/50"}`}>
                  {filters.excludeMyList && <Check size={10} strokeWidth={3} />}
                </div>
                <span className={`text-[12px] font-medium transition-colors ${filters.excludeMyList ? "text-white" : "text-white/70 group-hover:text-white"}`}>
                  {t('browse.excludeList')}
                </span>
              </button>

              <button
                type="button"
                data-browse-glass-18plus
                onClick={() => setSingleFilter("isAdult", filters.isAdult ? "" : "true")}
                className="group flex items-center gap-2 py-0.5 text-left"
              >
                <div className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all ${filters.isAdult ? "border-[#ff3b3b] bg-[#ff3b3b]/25 text-[#ff3b3b]" : "border-white/25 bg-transparent group-hover:border-white/50"}`}>
                  {filters.isAdult && <Check size={10} strokeWidth={3} />}
                </div>
                <span className={`text-[12px] font-bold tracking-wider transition-colors ${filters.isAdult ? "text-[#ff3b3b]" : "text-white/75 group-hover:text-white"}`}>
                  18+
                </span>
              </button>
            </div>

            <div className="ml-auto flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleReset}
                className="px-2 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-white/45 hover:text-white transition-colors"
              >
                {t('browse.reset')}
              </button>
              <button
                type="button"
                onClick={() => setOpenDropdown(null)}
                className="rounded-full border border-white/15 bg-white/[0.08] px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-white transition-all hover:bg-white/[0.15]"
              >
                {t('browse.close')}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="min-h-screen bg-[#03050a] font-sans text-white selection:bg-discord-500/30">
      <Navbar />

      <main className="container mx-auto max-w-[1720px] px-2 pb-16 pt-16 md:px-4 md:pt-20">

        {/* Page Head - Ultra Compact */}
        <div className="mb-6 flex flex-row items-center justify-between gap-4 font-sans">
          <div className="flex items-center gap-4">
            <span className="h-9 w-1 bg-white/75" />
            <h2 className="text-3xl font-light tracking-[-0.04em] text-white/90">{t('browse.title')}</h2>
          </div>
          <button 
            onClick={handleReset}
            className="group flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.035] px-5 py-2.5 text-[11px] font-bold uppercase tracking-[0.16em] text-white/50 transition-all hover:border-white/25 hover:bg-white/[0.07] hover:text-white"
          >
            <RefreshCw size={12} className={`transition-transform duration-500 ${isResetting ? 'rotate-[360deg]' : ''}`} />
            {t('browse.reset')}
          </button>
        </div>

        {/* Filters Interface */}
        <div className="mb-6">
          <div className="hidden flex-col gap-6 font-sans md:flex">
            <div data-browse-filter className="relative z-40 flex h-[76px] items-center gap-1.5 overflow-visible rounded-[22px] border border-white/[0.1] bg-[#0a0c10]/90 p-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.45)]">
              <div className="relative flex h-[54px] flex-[2.6] items-center rounded-[15px] border border-white/[0.08] bg-[#07090d]">
                <Search className="ml-4 mr-3 h-4 w-4 shrink-0 text-white/35" />
                <input
                  type="text"
                  placeholder={t('browse.placeholder')}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="h-full w-full bg-transparent pr-10 text-[13px] font-medium tracking-normal text-white outline-none placeholder:text-white/40"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    className="absolute right-3 flex h-6 w-6 items-center justify-center rounded-full text-white/45 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              {dropdownConfigs.map(dd => {
                const isOpen = openDropdown === dd.key;
                return (
                  <div key={dd.key} className={`${dd.key === "genre" ? "static xl:relative" : "relative"} flex items-center`}>
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(isOpen ? null : dd.key)}
                      className={`flex h-[48px] items-center justify-center gap-2.5 rounded-2xl border px-4 lg:px-5 transition-all ${
                        isOpen
                          ? "border-white/85 bg-white/[0.08] text-white"
                          : dd.active
                            ? "border-white/25 bg-white/[0.05] text-white"
                            : "border-transparent text-white/60 hover:bg-white/[0.05] hover:text-white"
                      }`}
                    >
                      <span className="whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.16em]">
                        {dd.label}
                      </span>
                      <ChevronDown size={12} className={`shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180 text-white" : "text-white/40"}`} />
                    </button>

                    {isOpen && (
                      <div
                        className={`absolute top-[calc(100%+12px)] z-100 rounded-[24px] border border-white/[0.12] bg-[rgba(13,14,17,0.85)] p-3 shadow-[0_24px_60px_rgba(0,0,0,0.65)] backdrop-blur-[20px] backdrop-saturate-150 ${
                          dd.key === "genre"
                            ? "left-1/2 -translate-x-1/2 w-[min(780px,calc(100vw-32px))] max-h-[calc(100vh-190px)] overflow-y-auto"
                            : dd.key === "advanced"
                              ? "right-0 w-[min(460px,calc(100vw-32px))] max-h-[calc(100vh-190px)] overflow-y-auto"
                              : "left-0 w-[260px]"
                        }`}
                      >
                        {renderDropdownContent(dd)}
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={handleShuffleSort}
                className="flex h-[48px] w-12 shrink-0 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.02] text-white/55 transition-all hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
              >
                <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} />
              </button>

              <button
                type="button"
                onClick={() => refetch()}
                className="flex h-[48px] shrink-0 items-center gap-2.5 rounded-2xl border border-white/15 bg-white/[0.07] px-6 font-bold text-white transition-all hover:bg-white/[0.14] active:scale-95"
              >
                <span className="text-[11px] uppercase tracking-[0.18em]">{t('browse.sync')}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>

          <div className="md:hidden flex flex-col gap-3">
            <div data-browse-filter className="relative z-40 space-y-2.5 rounded-[20px] border border-white/[0.1] bg-[#0a0c10]/90 p-3 shadow-2xl">
              <div className="relative flex h-10 items-center rounded-xl border border-white/[0.1] bg-[#07090d]">
                <Search className="ml-3 mr-2.5 h-4 w-4 shrink-0 text-white/35" />
                <input
                  type="text"
                  placeholder={t('browse.placeholder')}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="h-full w-full bg-transparent pr-9 text-[12px] font-medium text-white outline-none placeholder:text-white/40"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-full text-white/45 transition-colors hover:bg-white/10"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <div className="relative grid grid-cols-2 gap-2">
                {dropdownConfigs.map(dd => {
                  const isOpen = openDropdown === dd.key;
                  return (
                    <div key={dd.key} className="static group">
                      <button
                        type="button"
                        onClick={() => setOpenDropdown(isOpen ? null : dd.key)}
                        className={`flex h-10 w-full items-center justify-between rounded-xl border px-3.5 transition-all ${
                          isOpen
                            ? "border-white/85 bg-white/[0.08] text-white"
                            : dd.active
                              ? "border-white/25 bg-white/[0.05] text-white"
                              : "border-white/[0.08] bg-white/[0.02] text-white/60 hover:bg-white/[0.05]"
                        }`}
                      >
                        <span className="text-[10px] font-bold uppercase tracking-[0.16em]">
                          {dd.label}
                        </span>
                        <ChevronDown
                          size={12}
                          className={`transition-transform duration-200 ${isOpen ? "rotate-180 text-white" : "text-white/35"}`}
                        />
                      </button>

                      {isOpen && (
                        <div
                          className={`absolute left-[-11px] right-[-11px] top-[calc(100%+56px)] z-100 rounded-[24px] border border-white/[0.12] bg-[rgba(13,14,17,0.88)] p-3 shadow-[0_24px_60px_rgba(0,0,0,0.65)] backdrop-blur-[20px] backdrop-saturate-150 ${
                            dd.key === "genre"
                              ? "w-auto max-h-[55vh] overflow-y-auto"
                              : dd.key === "advanced"
                                ? "w-auto max-h-[60vh] overflow-y-auto"
                                : "right-auto w-[min(260px,calc(100vw-20px))]"
                          }`}
                        >
                          {renderDropdownContent(dd, { isMobile: true })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleShuffleSort}
                  className="flex h-10 flex-1 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-white/55 transition-all hover:bg-white/[0.08] hover:text-white"
                >
                  <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} />
                </button>
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="flex h-10 flex-2 items-center justify-center gap-2.5 rounded-xl border border-white/15 bg-white/[0.08] font-bold text-white transition-all hover:bg-white/[0.14] active:scale-95"
                >
                  <span className="text-[11px] font-bold uppercase tracking-[0.18em]">{t('browse.sync')}</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            {(filters.include.length + filters.exclude.length + filters.formats.length + (filters.status ? 1 : 0) + (filters.year ? 1 : 0)) > 0 && (
              <>
                <button onClick={handleReset} className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 border border-white/10 hover:border-primary/50 hover:bg-primary/5 text-white/40 hover:text-primary rounded-full text-[9px] font-bold uppercase tracking-widest transition-all mr-2">
                  <Trash2 size={10} /> {t('browse.reset')}
                </button>
                {filters.include.map(g => (
                  <div key={g} className="group flex items-center gap-2 px-3 py-1.5 bg-primary/20 border border-primary/30 rounded-full text-[9px] text-primary font-bold uppercase tracking-widest transition-all">
                    {g}
                    <X size={10} className="cursor-pointer text-primary/50 group-hover:text-primary" onClick={() => toggleGenre(g)} />
                  </div>
                ))}
                {filters.exclude.map(g => (
                  <div key={g} className="group flex items-center gap-2 px-3 py-1.5 bg-white/5 border border-white/10 rounded-full text-[9px] text-white/30 font-bold uppercase tracking-widest">
                    <span className="line-through">{g}</span>
                    <X size={10} className="cursor-pointer text-white/20 group-hover:text-white" onClick={() => toggleGenre(g)} />
                  </div>
                ))}
                {filters.formats.map(f => (
                  <div key={f} className="group flex items-center gap-2 px-3 py-1.5 bg-blue-600/10 border border-blue-600/30 rounded-full text-[9px] text-blue-500 font-bold uppercase tracking-widest">
                    {f}
                    <X size={10} className="cursor-pointer text-blue-500/50 group-hover:text-blue-500" onClick={() => toggleFilter('formats', f)} />
                  </div>
                ))}
                {filters.status && (
                  <div className="group flex items-center gap-2 px-3 py-1.5 bg-green-600/10 border border-green-600/30 rounded-full text-[9px] text-green-500 font-bold uppercase tracking-widest">
                    {filters.status.replace('_', ' ')}
                    <X size={10} className="cursor-pointer text-green-500/50 group-hover:text-green-500" onClick={() => setSingleFilter('status', '')} />
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Results */}
        <div className="relative min-h-[500px]">
          {result.isJikanFallback && (
            <div className="mb-6 p-4 rounded-xl bg-orange-500/10 border border-orange-500/20 flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div className="p-2 bg-orange-500/20 rounded-lg shrink-0">
                <AlertTriangle className="text-orange-500" size={20} />
              </div>
              <div>
                <h4 className="text-orange-500 font-bold text-[13px] uppercase tracking-wider mb-1">{t('browse.degraded')}</h4>
                <p className="text-orange-500/80 text-xs font-medium leading-relaxed">
                  {t('browse.degradedDesc')}
                </p>
              </div>
            </div>
          )}

          {(isLoading || (isFetching && animeList.length === 0)) ? (
            <div className="grid grid-cols-2 gap-x-5 gap-y-10 opacity-40 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {Array.from({ length: 32 }).map((_, i) => <SkeletonCard key={i} />)}
            </div>
          ) : animeList.length > 0 ? (
            <div className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {animeList.map(anime => (
                <div key={anime.id} className="relative min-w-0 text-center [&_h3]:!text-center">
                  <AnimeCard anime={anime} variant="anixo" />
                  {anime.episodes && (
                    <span className="pointer-events-none absolute bottom-[54px] left-2 z-20 border border-white/15 bg-black/85 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white/85">
                      EP {anime.episodes}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-48 text-center">
              <div className="w-28 h-28 bg-white/5 rounded-full flex items-center justify-center mb-10 shadow-inner group">
                <Search size={32} className="text-white/10 group-hover:text-primary transition-colors" />
              </div>
              <h3 className="text-3xl font-bold tracking-tight mb-4">{t('browse.noResults')}</h3>
              <p className="text-white/40 max-w-sm text-sm mb-12 leading-relaxed font-medium">{t('browse.noResultsDesc')}</p>
              <button
                onClick={handleReset}
                className="px-12 py-4 bg-primary hover:bg-yellow-400 text-black text-[12px] font-bold uppercase tracking-[0.3em] rounded transition-all shadow-2xl active:scale-95"
              >
                {t('browse.clearFilters')}
              </button>
            </div>
          )}
        </div>

        {/* Persistent Pagination */}
        {(result.pageInfo?.lastPage > 1 || result.pageInfo?.hasNextPage) && (
          <div className={`mt-24 mb-10 transition-all duration-1000 ${isLoaded ? 'opacity-100' : 'opacity-0'}`}>
            <Pagination 
              currentPage={filters.page} 
              totalPages={Math.min(
                result.pageInfo?.lastPage || (result.pageInfo?.hasNextPage ? filters.page + 1 : filters.page),
                Math.floor(5000 / (filters.search ? 50 : 30))
              )} 
              onPageChange={handlePageChange} 
            />
          </div>
        )}
        </main>

      <Footer />
    </div>
  );
}
