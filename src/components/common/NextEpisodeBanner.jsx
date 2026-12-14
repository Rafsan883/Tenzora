import { useState, useEffect } from "react";

// Next-episode countdown banner.
// Fix 2026-12-14: when anime details came from a fallback source
// (Jikan/Kitsu set nextAiringEpisode: null), the timer silently
// disappeared — seen on phone while desktop showed it. The banner now
// fetches the airing schedule directly from AniList (browser-direct,
// same fallback pattern the app already uses) whenever the schedule is
// missing, so the timer shows on every device/source.
export default function NextEpisodeBanner({ anime }) {
  const [fetched, setFetched] = useState(null);
  const [timeLeft, setTimeLeft] = useState(null);

  const provided = anime?.nextAiringEpisode?.airingAt ? anime.nextAiringEpisode : null;
  const nextEpisode = provided || fetched;
  const airingAt = nextEpisode?.airingAt;

  // Self-fetch schedule when details source did not provide it.
  useEffect(() => {
    if (provided || !anime?.id) return;
    let cancelled = false;
    const isMal = Boolean(anime.isMAL || anime.idMal === anime.id);
    const query = `query ($id: Int, $idMal: Int) {
      Media(id: $id, idMal: $idMal, type: ANIME) {
        status
        nextAiringEpisode { airingAt episode }
      }
    }`;
    const variables = isMal ? { idMal: anime.idMal || anime.id } : { id: anime.id };
    fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled) return;
        const media = json?.data?.Media;
        if (media?.status === "RELEASING" && media?.nextAiringEpisode?.airingAt) {
          setFetched(media.nextAiringEpisode);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [provided, anime?.id, anime?.idMal, anime?.isMAL]);

  useEffect(() => {
    if (!airingAt) return;
    const calculateTimeLeft = () => {
      const diff = airingAt - Math.floor(Date.now() / 1000);
      if (diff <= 0) { setTimeLeft(null); return; }
      setTimeLeft({
        days: Math.floor(diff / 86400),
        hours: Math.floor((diff % 86400) / 3600),
        minutes: Math.floor((diff % 3600) / 60),
        seconds: diff % 60,
      });
    };
    calculateTimeLeft();
    const timer = setInterval(calculateTimeLeft, 1000);
    return () => clearInterval(timer);
  }, [airingAt]);

  if (!nextEpisode?.airingAt) return null;
  if (provided && anime.status !== "RELEASING") return null;

  const releaseDate = new Date(airingAt * 1000).toLocaleString(undefined, {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true,
  });

  return (
    <div className="w-full overflow-visible bg-[#121214] border border-white/5 rounded-md px-3 sm:px-6 py-3.5 sm:py-4 text-center mt-4 sm:mt-6">
      <p className="flex flex-col items-center gap-1 text-[13px] sm:block sm:text-[14px] font-bold text-white tracking-wide font-mono leading-snug sm:leading-relaxed break-words">
        <span>
          Episode <span className="text-discord-500">{nextEpisode.episode}</span> is scheduled to release on {releaseDate}
        </span>
        {timeLeft && (
          <span className="block text-discord-500 leading-snug sm:ml-2 sm:inline whitespace-nowrap">
            (in {timeLeft.days}d {String(timeLeft.hours).padStart(2, "0")}h {String(timeLeft.minutes).padStart(2, "0")}m {String(timeLeft.seconds).padStart(2, "0")}s)
          </span>
        )}
      </p>
    </div>
  );
}
