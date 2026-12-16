// TenZora sidebar v3 (2026-12-16) — visual polish only; routes/logic unchanged.
import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { X, ChevronRight, LayoutGrid, List, Shuffle, MessageSquare, Film, Tv, Clapperboard, MonitorPlay, Sparkles, Home, MessagesSquare, Users, Search } from "lucide-react";
import { ALL_GENRES } from "../../constants/genres";

export default function NavSidebar({ open, onClose, initialTab = "menu" }) {
 const [activeTab, setActiveTab] = useState(initialTab);
 const [genreQuery, setGenreQuery] = useState("");
 const navigate = useNavigate();
 const location = useLocation();

 const [prevOpen, setPrevOpen] = useState(open);
 const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
 const panelRef = useRef(null);

 if (open !== prevOpen || initialTab !== prevInitialTab) {
 setPrevOpen(open);
 setPrevInitialTab(initialTab);
 if (open) {
 setActiveTab(initialTab);
 }
 }

 const displayGenres = ALL_GENRES.filter((g) =>
 g.toLowerCase().includes(genreQuery.trim().toLowerCase())
 );
 const params = new URLSearchParams(location.search);
 const activeFormat = location.pathname === "/browse" ? params.get("format") : null;
 const activeGenre = location.pathname === "/browse" ? params.get("genre") : null;

 // Body Scroll Lock
 useEffect(() => {
 if (open) {
 document.body.style.overflow = "hidden";
 } else {
 document.body.style.overflow = "";
 }
 return () => {
 document.body.style.overflow = "";
 };
 }, [open]);

 // Close on outside click
 useEffect(() => {
 function handleClick(e) {
 if (panelRef.current && !panelRef.current.contains(e.target)) {
 onClose();
 }
 }
 if (open) {
 document.addEventListener("mousedown", handleClick);
 }
 return () => document.removeEventListener("mousedown", handleClick);
 }, [open, onClose]);

 const types = [
 { label: "Movies", value: "MOVIE", icon: Film },
 { label: "TV Series", value: "TV", icon: Tv },
 { label: "OVAs", value: "OVA", icon: Clapperboard },
 { label: "ONAs", value: "ONA", icon: MonitorPlay },
 { label: "Specials", value: "SPECIAL", icon: Sparkles },
 ];

 const quickLinks = [
 { label: "Home", path: "/home", icon: Home },
 ...(import.meta.env.VITE_ENABLE_NSFW === 'true' ? [{ label: "HENTAI (18+)", path: "/nsfw", icon: Sparkles }] : []),
 { label: "Live Chat", path: "/chat", icon: MessagesSquare },
 { label: "Watch Together", path: "/watch2gether", icon: Users },
 { label: "Community", path: "/community", icon: Users },
 ];

 if (!open) return null;

 const rowClass = (active) =>
 `relative flex items-center gap-3 rounded-lg px-3 py-2.5 transition-all group ${
 active
 ? "bg-discord-500/15 text-white before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2 before:h-5 before:w-[3px] before:rounded-full before:bg-discord-400"
 : "text-white/60 hover:bg-white/[0.04] hover:text-white"
 }`;

 return (
 <div className="fixed inset-0 z-[200] bg-black/50 backdrop-blur-sm">
 <div
 ref={panelRef}
 className="fixed left-0 top-0 h-full w-[280px] max-w-[86vw] bg-gradient-to-b from-[#101018] to-[#0B0B0E] border-r border-discord-500/20 shadow-[20px_0_60px_rgba(0,0,0,0.8)] flex flex-col animate-in slide-in-from-left duration-300"
 >
 {/* Header with Close */}
 <div className="px-4 py-3 flex items-center justify-between">
 <div className="flex items-center gap-0">
 <img src="/logo.png" alt="TenZora" className="h-[98px] object-contain -ml-2" />
 </div>
 <button onClick={onClose} aria-label="Close menu" className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-white/40 hover:border-discord-400/50 hover:text-white transition-colors"><X size={16} /></button>
 </div>

 {/* Tab Controls */}
 <div className="mx-4 mt-1 flex rounded-full border border-white/[0.06] bg-white/[0.03] p-1">
 {[
 { id: "menu", label: "Menu", icon: List },
 { id: "genre", label: "Genre", icon: LayoutGrid }
 ].map((tab) => (
 <button
 key={tab.id}
 onClick={() => setActiveTab(tab.id)}
 className={`flex-1 rounded-full py-2 flex items-center justify-center gap-2 transition-all ${activeTab === tab.id ? "bg-discord-500 text-white shadow-[0_4px_16px_rgba(88,101,242,0.35)]" : "text-white/35 hover:text-white/70"
 }`}
 >
 <tab.icon size={13} strokeWidth={activeTab === tab.id ? 3 : 2} />
 <span className="text-[10px] font-semibold uppercase tracking-widest">
 {tab.label}
 </span>
 {tab.id === "genre" && (
 <span className={`text-[9px] font-semibold ${activeTab === tab.id ? "text-white/80" : "text-discord-400"}`}>{ALL_GENRES.length}</span>
 )}
 </button>
 ))}
 </div>

 {/* Tab Content Area */}
 <div className="flex-1 overflow-y-auto overscroll-none mt-1 scrollbar-hide">

 {/* MENU TAB */}
 {activeTab === "menu" && (
 <div className="p-4 pb-20 space-y-7 animate-in fade-in duration-300">
 <section className="space-y-3">
 <h3 className="text-[9px] font-semibold uppercase tracking-[0.3em] text-white/25 ml-1">Discovery</h3>
 <div className="flex flex-col gap-1">
 {types.map((type) => (
 <Link
 key={type.value}
 to={`/browse?format=${type.value}`}
 onClick={onClose}
 className={`${rowClass(activeFormat === type.value)} text-[15px] font-medium`}
 >
 <type.icon size={16} className={activeFormat === type.value ? "text-discord-400" : "text-white/30 group-hover:text-discord-400 transition-colors"} />
 <span className="flex-1">{type.label}</span>
 <ChevronRight size={14} className="text-white/15 group-hover:text-discord-400 transition-colors" />
 </Link>
 ))}
 </div>
 </section>

 <section className="pt-5 border-t border-white/[0.06] space-y-3">
 <h3 className="text-[9px] font-semibold uppercase tracking-[0.3em] text-white/25 ml-1">Quick Navigation</h3>
 <div className="flex flex-col gap-1">
 {quickLinks.map((link) => (
 <Link
 key={link.path}
 to={link.path}
 onClick={onClose}
 className={`${rowClass(location.pathname === link.path)} text-[13px] font-medium`}
 >
 <link.icon size={15} className={location.pathname === link.path ? "text-discord-400" : "text-white/30 group-hover:text-discord-400 transition-colors"} />
 <span>{link.label}</span>
 </Link>
 ))}

 {/* Random Anime */}
 <button
   onClick={async () => {
     try {
       const { getTrendingAnime } = await import('../../services/api');
       const { getWatchUrl } = await import('../../utils/url');
       const res = await getTrendingAnime(1);
       if (res?.media?.length) {
         const randomAnime = res.media[Math.floor(Math.random() * res.media.length)];
         navigate(getWatchUrl(randomAnime.id, randomAnime.title) + '?autoplay=1');
       }
     } catch (e) {
       console.error("Failed to fetch random anime", e);
     }
     onClose();
   }}
   className={`${rowClass(false)} text-[13px] font-medium text-left w-full`}
 >
   <Shuffle size={15} className="shrink-0 text-white/30 group-hover:text-discord-400 transition-colors" /> Random Anime
 </button>
 {/* AI Recommendation */}
 <button
   onClick={() => {
     window.dispatchEvent(new CustomEvent('open-ai-chat'));
     onClose();
   }}
   className={`${rowClass(false)} text-[13px] font-medium text-left w-full`}
 >
   <MessageSquare size={15} className="shrink-0 text-white/30 group-hover:text-discord-400 transition-colors" /> AI Recommendation
 </button>
 </div>
 </section>
 </div>
 )}

 {/* GENRE TAB */}
 {activeTab === "genre" && (
 <div className="p-4 pb-20 animate-in fade-in duration-300">
 <div className="relative mb-4">
 <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
 <input
 value={genreQuery}
 onChange={(e) => setGenreQuery(e.target.value)}
 placeholder="Search genres…"
 className="w-full rounded-full border border-white/[0.08] bg-white/[0.03] py-2 pl-9 pr-3 text-[12px] text-white placeholder:text-white/30 outline-none focus:border-discord-400/60"
 />
 </div>
 <div className="grid grid-cols-2 gap-2">
 {displayGenres.map((genre) => (
 <Link
 key={genre}
 to={`/browse?genre=${genre}`}
 onClick={onClose}
 className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-all ${
 activeGenre === genre
 ? "border-discord-400/60 bg-discord-500/15 text-white"
 : "border-white/[0.06] bg-white/[0.02] text-white/50 hover:border-discord-400/40 hover:text-white"
 }`}
 >
 <div className="w-[4px] h-[4px] bg-discord-500 rounded-full shrink-0" />
 <span className="text-[11px] font-medium leading-tight truncate">{genre}</span>
 </Link>
 ))}
 </div>
 {displayGenres.length === 0 && (
 <p className="mt-4 text-center text-[12px] text-white/35">No genres found</p>
 )}
 </div>
 )}
 </div>

 </div>
 </div>
 );
}
