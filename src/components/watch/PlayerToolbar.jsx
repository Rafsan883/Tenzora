import { useRef, useEffect } from "react";
import {
  Moon, FastForward, PlayCircle, SkipForward, SkipBack,
  Heart, Flag, MessageSquare, Mic, Users, Clock, Monitor
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { NUMBERED_SERVERS, NAMED_SERVERS, CLASSIC_SERVERS_LABEL, NAKAMA_SERVERS_LABEL } from "../../constants/servers";

export default function PlayerToolbar({
  isFocusMode, setIsFocusMode,
  isTheaterMode, setIsTheaterMode,
  autoNext, setAutoNext,
  autoPlay, setAutoPlay,
  activeEpisode, episodesList,
  goPrevEpisode, goNextEpisode,
  playerLang, setPlayerLang,
  hasSub, hasDub,
  activeServer, setActiveServer,
  isBookmarked, isWatchlistLoading,
  showWatchlistDropdown, setShowWatchlistDropdown,
  backendWatchlist, handleUpdateWatchlistStatus, id,
  handleReport, reportSuccess,
  wtRoom, handleCreateWtRoom, handleScheduleWtRoom
}) {
  const { t } = useTranslation();
  const watchlistRef = useRef(null);

  // Close watchlist dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (watchlistRef.current && !watchlistRef.current.contains(event.target)) {
        setShowWatchlistDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [setShowWatchlistDropdown]);

  return (
    <>
      {/* Action Toolbar */}
      <section
        className="relative w-full bg-[#09090b] border border-white/10 px-4 py-3 flex flex-wrap items-center justify-between select-none"
      >
        <div className="flex flex-wrap items-center gap-6">
          <button
            onClick={() => setIsFocusMode(!isFocusMode)}
            className={`flex items-center gap-2 transition-all ${isFocusMode ? 'text-discord-500' : 'text-white/70 hover:text-white'}`}
            title={t('player.focus')}
          >
            <Moon size={16} fill={isFocusMode ? "currentColor" : "none"} />
            <span className="text-[13px] font-semibold tracking-wide">{t('player.focus')}</span>
          </button>

          <button
            onClick={() => setIsTheaterMode(!isTheaterMode)}
            className={`flex items-center gap-2 transition-all ${isTheaterMode ? 'text-discord-500' : 'text-white/70 hover:text-white'}`}
            title="Theater Mode"
          >
            <Monitor size={16} />
            <span className="text-[13px] font-semibold tracking-wide">Theater</span>
          </button>

          <div className={`flex items-center gap-6 ${wtRoom && !wtRoom.isHost ? 'pointer-events-none opacity-40' : ''}`}>
            <button
              onClick={() => setAutoNext(!autoNext)}
              className="flex items-center gap-2 group transition-all"
              title={t('player.autoNext')}
            >
              <FastForward size={16} className={`transition-all ${autoNext ? 'text-discord-500' : 'text-white/60 group-hover:text-white'}`} />
              <span className={`text-[13px] font-semibold tracking-wide ${autoNext ? 'text-white' : 'text-white/70'}`}>{t('player.autoNext')}</span>
            </button>

            <button
              onClick={() => setAutoPlay(!autoPlay)}
              className="flex items-center gap-2 group transition-all"
              title={t('player.autoPlay')}
            >
              <PlayCircle size={16} className={`transition-all ${autoPlay ? 'text-discord-500' : 'text-white/60 group-hover:text-white'}`} />
              <span className={`text-[13px] font-semibold tracking-wide ${autoPlay ? 'text-white' : 'text-white/70'}`}>{t('player.autoPlay')}</span>
            </button>
          </div>
        </div>

        <div className={`flex items-center gap-6 ml-auto sm:ml-0 ${wtRoom && !wtRoom.isHost ? 'pointer-events-none opacity-40' : ''}`}>
          <button
            onClick={goPrevEpisode}
            className={`flex items-center gap-1.5 transition-all ${activeEpisode <= 1 ? 'opacity-30 pointer-events-none' : 'text-white/70 hover:text-white'}`}
            title={t('player.prev')}
          >
            <SkipBack size={16} fill="currentColor" />
            <span className="hidden sm:inline text-[13px] font-semibold tracking-wide">{t('player.prev')}</span>
          </button>
          <button
            onClick={goNextEpisode}
            className={`flex items-center gap-1.5 transition-all ${activeEpisode >= episodesList.length ? 'opacity-30 pointer-events-none' : 'text-white/70 hover:text-white'}`}
            title={t('player.next')}
          >
            <SkipForward size={16} fill="currentColor" />
            <span className="hidden sm:inline text-[13px] font-semibold tracking-wide">{t('player.next')}</span>
          </button>

          {!isFocusMode && (
            <>
              <div className="relative" ref={watchlistRef}>
                <button
                  onClick={() => setShowWatchlistDropdown(!showWatchlistDropdown)}
                  disabled={isWatchlistLoading}
                  className={`flex items-center gap-2 transition-all ${isBookmarked ? 'text-discord-500' : 'text-white/70 hover:text-white'}`}
                >
                  {isWatchlistLoading ? (
                    <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <Heart size={15} fill={isBookmarked ? "currentColor" : "none"} />
                  )}
                  <span className="hidden sm:inline text-[13px] font-semibold tracking-wide">
                    {isWatchlistLoading ? 'Saving...' : 'Bookmark'}
                  </span>
                </button>

                {showWatchlistDropdown && (
                  <>
                    <div className="fixed inset-0 z-[100] bg-black/60 sm:hidden" onClick={(e) => { e.stopPropagation(); setShowWatchlistDropdown(false); }}></div>
                    <div className="fixed bottom-0 left-0 w-full sm:absolute sm:bottom-full sm:mb-3 sm:right-0 bg-[#09090b] border-t sm:border border-white/10 rounded-t-xl sm:rounded-md shadow-2xl py-4 sm:py-2 sm:min-w-[150px] z-[110] animate-in slide-in-from-bottom-2 duration-200">
                    {["Watching", "Planning", "Completed", "On-Hold", "Dropped"].map((status) => {
                      const bookmarkItem = backendWatchlist.find(item => item.animeId === String(id));
                      const isActive = bookmarkItem?.status === status;
                      return (
                        <button
                          key={status}
                          onClick={() => { handleUpdateWatchlistStatus(status); setShowWatchlistDropdown(false); }}
                          className={`w-full text-left px-5 sm:px-4 py-3 sm:py-2 text-[12px] uppercase tracking-widest font-bold transition-colors ${isActive ? 'text-discord-500 bg-discord-500/5' : 'text-white/60 hover:text-white hover:bg-white/5'}`}
                        >
                          {status}
                        </button>
                      );
                    })}
                    {isBookmarked && (
                      <div className="border-t border-white/10 mt-2 pt-2">
                        <button
                          onClick={() => { handleUpdateWatchlistStatus("Remove"); setShowWatchlistDropdown(false); }}
                          className="w-full text-left px-5 sm:px-4 py-3 sm:py-2 text-[12px] uppercase tracking-widest font-bold text-red-500 hover:bg-red-500/10 transition-colors"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                    <div className={isBookmarked ? "" : "border-t border-white/10 mt-2 pt-2"}>
                      <button
                        onClick={() => setShowWatchlistDropdown(false)}
                        className="w-full text-left px-5 sm:px-4 py-3 sm:py-2 text-[12px] uppercase tracking-widest font-bold text-white/50 hover:text-white transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </>
              )}
              </div>

              <button
                onClick={handleReport}
                className={`flex items-center gap-2 transition-all ${reportSuccess ? 'text-green-500' : 'text-white/70 hover:text-white'}`}
              >
                <Flag size={16} />
                <span className="hidden sm:inline text-[13px] font-semibold tracking-wide uppercase">{t('player.report')}</span>
              </button>

              {/* Anaixo.buzz Embeds Link */}
              <a
                href="https://anixo.buzz"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center text-white/70 hover:text-discord-500 transition-all group"
                title="Get Free Anime Iframe Embeds at anaixo.buzz"
              >
                <span className="text-[17px] transform group-hover:scale-125 transition-transform duration-200">🌐</span>
              </a>

              {/* Watch Together Button */}
              {!wtRoom && handleCreateWtRoom && (
                <div className="flex items-center bg-[#121214] rounded-md border border-white/10 overflow-hidden">
                  <button
                    onClick={handleCreateWtRoom}
                    className="flex items-center justify-center transition-all text-white/70 hover:text-white hover:bg-white/10 px-3 py-1.5"
                    title="Start Watch Together Now"
                  >
                    <Users size={16} />
                  </button>
                  {handleScheduleWtRoom && (
                    <>
                      <div className="w-px h-5 bg-white/20"></div>
                      <button
                        onClick={handleScheduleWtRoom}
                        className="px-3 py-1.5 text-white/70 hover:text-white hover:bg-white/10 transition-all"
                        title="Schedule for Later"
                      >
                        <Clock size={16} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Server Selector Section */}
      {!isFocusMode && !(wtRoom && !wtRoom.isHost) && (
        <section className="w-full bg-[#121214] border-x border-b border-white/10 px-4 py-3.5 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
            <div className="text-center sm:text-left">
              <h3 className="text-[16px] font-bold text-white tracking-wide font-mono leading-tight">
                You are watching <span className="text-discord-500">{t('player.episode')} {activeEpisode}</span>
              </h3>
              <p className="text-[10px] text-white/50 font-bold uppercase tracking-[0.15em] mt-0.5 font-mono">
                SWITCH SERVERS IF THE CURRENT LINK IS UNSTABLE.
              </p>
            </div>
            <div className="flex self-center sm:self-auto bg-[#09090b] rounded-md border border-white/10 p-1">
              <button
                onClick={() => setPlayerLang("sub")}
                disabled={!hasSub}
                className={`flex items-center gap-2 px-5 py-2 text-[12px] font-bold uppercase tracking-widest rounded-md transition-all ${playerLang === "sub" ? "bg-discord-600 text-white" : "text-white/50 hover:text-white"
                  } ${!hasSub ? "opacity-20 pointer-events-none" : ""}`}
              >
                <MessageSquare size={14} fill="currentColor" className={playerLang === "sub" ? "" : "opacity-50"} />
                SUB
              </button>
              <button
                onClick={() => setPlayerLang("dub")}
                disabled={!hasDub}
                className={`flex items-center gap-2 px-5 py-2 text-[12px] font-bold uppercase tracking-widest rounded-md transition-all ${playerLang === "dub" ? "bg-discord-600 text-white" : "text-white/50 hover:text-white"
                  } ${!hasDub ? "opacity-20 pointer-events-none" : ""}`}
              >
                <Mic size={14} fill="currentColor" className={playerLang === "dub" ? "" : "opacity-50"} />
                DUB
              </button>
            </div>

          </div>

          {/* Classic servers: all 6 in ONE row on desktop, 3+3 on mobile */}
          <div className="flex flex-col md:flex-row md:items-center gap-1.5 md:gap-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/50 font-mono text-center md:text-left md:w-36 md:shrink-0 md:whitespace-nowrap">
              {CLASSIC_SERVERS_LABEL}
            </p>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2 flex-1">
              {NUMBERED_SERVERS.map((server) => (
                <button
                  key={server.id}
                  onClick={() => setActiveServer(server.id)}
                  className={`px-2 py-2 min-h-[38px] md:min-h-[40px] text-[10px] md:text-[11px] font-bold uppercase tracking-wider rounded-md border transition-all font-mono whitespace-nowrap ${activeServer === server.id
                    ? "bg-discord-600 border-discord-600 text-white"
                    : "border-white/10 text-white/60 hover:text-white hover:border-white/20 bg-[#09090b]"
                    }`}
                >
                  {server.label}
                </button>
              ))}
            </div>
          </div>

          {/* Nakama servers: all 6 in ONE row on desktop, 3+3 on mobile.
              All are allowed in Watch2Gather; the player adapter
              decides full sync (native HLS/MP4) vs manual (iframe). */}
          <div className="flex flex-col md:flex-row md:items-center gap-1.5 md:gap-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-discord-500/80 font-mono text-center md:text-left md:w-36 md:shrink-0 md:whitespace-nowrap">
              {NAKAMA_SERVERS_LABEL}
            </p>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2 flex-1">
              {NAMED_SERVERS.map((server) => (
                <button
                  key={server.id}
                  onClick={() => setActiveServer(server.id)}
                  title={`${server.label} — Watch Together supported`}
                  className={`px-2 py-2 min-h-[38px] md:min-h-[40px] text-[10px] md:text-[11px] font-bold uppercase tracking-wider rounded-md border transition-all font-mono whitespace-nowrap ${activeServer === server.id
                    ? "bg-discord-600 border-discord-600 text-white"
                    : "border-discord-600/40 text-white/70 hover:text-white hover:border-discord-600/70 bg-[#09090b]"
                    }`}
                >
                  {server.label}
                </button>
              ))}
            </div>
          </div>
          {wtRoom && (
            <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-white/50 font-mono">
              Watch Together · {wtRoom.syncLabel || "Full sync on native player, manual on embed"}
            </p>
          )}
        </section>
      )}
    </>
  );
}
