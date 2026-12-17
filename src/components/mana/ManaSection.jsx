import { useState } from "react";
import { createPortal } from "react-dom";

// TenZora Mana UI — exactly the approved preview:
// 6-rank ladder (name, threshold, coloured icon), avatar progress line,
// and the "Mana & Ranks" modal with Your Progress + how Mana increases.
// Values come from the server (account-stored in MongoDB); this component
// only displays them, it never stores or computes a balance locally.

export const MANA_RANKS_UI = [
  { name: "Newbie", at: 0, label: "Start", icon: "ϟ", color: "text-white/60" },
  { name: "Side Character", at: 1000, label: "M 1,000", icon: "✦", color: "text-cyan-400" },
  { name: "Casual Watcher", at: 20000, label: "M 20,000", icon: "⛩", color: "text-red-400" },
  { name: "Seasonal Viewer", at: 50000, label: "M 50,000", icon: "◉", color: "text-emerald-400" },
  { name: "Certified Weeb", at: 100000, label: "M 100,000", icon: "≫", color: "text-orange-400" },
  { name: "Ascended Weeb", at: 500000, label: "M 500,000", icon: "♛", color: "text-amber-400" },
];

export function manaRankOf(mana) {
  const m = Math.max(0, Math.floor(Number(mana) || 0));
  let idx = 0;
  MANA_RANKS_UI.forEach((r, i) => { if (m >= r.at) idx = i; });
  const current = MANA_RANKS_UI[idx];
  const next = MANA_RANKS_UI[idx + 1] || null;
  const progress = next
    ? Math.min(100, Math.max(0, ((m - current.at) / (next.at - current.at)) * 100))
    : 100;
  return { mana: m, current, next, progress };
}

const EARN_ROWS = [
  ["Watch episodes", "+2 M per 10 minutes watched (max +10 M per episode per day)"],
  ["Comment", "+5 M per comment (max +25 M per day)"],
  ["Daily login", "+20 M once every day"],
  ["Login streak", "+5 M extra per consecutive day (up to +50 M) — come back daily to keep it"],
];

export function ManaModal({ mana, onClose }) {
  const { mana: total, current, next, progress } = manaRankOf(mana);
  const modal = (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Mana and Ranks"
    >
      <div
        className="relative w-full max-w-[560px] rounded-2xl border border-white/15 bg-[#101013] p-6 shadow-[0_24px_80px_rgba(0,0,0,.6)] sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 text-lg leading-none text-white/60 transition-colors hover:text-white"
        >
          ×
        </button>
        <h3 className="text-[22px] font-extrabold tracking-[-0.02em] text-white">Mana &amp; Ranks</h3>
        <p className="mt-3 text-[15px] leading-relaxed text-white/55">
          Mana is earned by watching episodes, commenting and daily login streaks.
        </p>

        <h4 className="mt-7 text-[16px] font-bold text-white">Your Progress</h4>
        <p className="mt-2 text-[15px] text-white/55">
          {current.name} <span className="mx-1">•</span> {total.toLocaleString()} M
        </p>
        <p className="mt-1 text-[15px] text-white/55">
          {next
            ? `Next rank: ${next.name} at ${next.at.toLocaleString()} M`
            : "Highest rank reached — Ascended Weeb"}
        </p>
        <div className="mt-4 h-[5px] overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-sky-500" style={{ width: `${progress}%` }} />
        </div>

        <h4 className="mt-7 text-[16px] font-bold text-white">How to earn Mana</h4>
        <ul className="mt-3 space-y-2.5">
          {EARN_ROWS.map(([title, desc]) => (
            <li key={title} className="flex items-start justify-between gap-4 text-[13.5px]">
              <span className="shrink-0 font-bold text-white/85">{title}</span>
              <span className="text-right text-white/50">{desc}</span>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-[12.5px] leading-relaxed text-white/40">
          Mana is saved to your account on the server — log in on any device and
          your Mana and rank are exactly where you left them. Mana never decreases.
        </p>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}

// Rank ladder + avatar progress line, as in the approved public-profile
// preview. Clicking opens the Mana & Ranks modal.
export default function ManaSection({ profile }) {
  const [open, setOpen] = useState(false);
  const mana = profile?.mana ?? profile?.totalMana ?? 0;
  const { current, progress } = manaRankOf(mana);
  return (
    <section aria-label="Mana and ranks" className="mt-2">
      {/* MANA_RANK_HOVER_ANIMATION_V1 */}
      <style>{`
        .mana-rank-icon{display:inline-block;transition:transform .35s cubic-bezier(.34,1.56,.64,1),filter .35s ease,opacity .35s ease;will-change:transform,filter}
        .group:hover .mana-rank-icon,.group:active .mana-rank-icon{transform:translateY(-4px) scale(1.65) rotate(-4deg);filter:drop-shadow(0 0 6px currentColor) drop-shadow(0 0 16px currentColor);opacity:1;animation:manaRankFloat .9s ease-in-out infinite alternate}
        .mana-rank-unlocked{filter:drop-shadow(0 0 3px currentColor)}
        @keyframes manaRankFloat{from{margin-top:8px}to{margin-top:4px}}
        @media (prefers-reduced-motion:reduce){.mana-rank-icon{transition:none;animation:none!important}}
      `}</style>
      <button type="button" onClick={() => setOpen(true)} className="block w-full text-left">
        <div className="grid grid-cols-3 gap-y-5 sm:grid-cols-6">
          {MANA_RANKS_UI.map((r) => (
            <div key={r.name} className="group flex flex-col items-center px-1 text-center">
              <span className={`text-[12.5px] font-bold sm:text-[13.5px] ${r.name === current.name ? "text-white" : "text-white/85"}`}>
                {r.name}
              </span>
              <span className="mt-1 text-[11.5px] text-white/45">{r.label}</span>
              <span className={`mana-rank-icon mt-2 text-[17px] leading-none ${r.color} ${Number(mana)>=r.at?"mana-rank-unlocked":"opacity-45"}`} aria-hidden="true">{r.icon}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 flex items-center gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-[#1b1b1f] text-[12px] font-bold text-white/80">
            {profile?.avatar
              ? <img src={profile.avatar} alt="" className="h-full w-full object-cover" />
              : (profile?.displayName || profile?.username || "U").slice(0, 1).toUpperCase()}
          </span>
          <span className="relative h-[3px] flex-1 rounded-full bg-white/15">
            <span
              className="absolute inset-y-0 left-0 rounded-full bg-sky-500"
              style={{ width: `${progress}%` }}
            />
          </span>
          <span className="shrink-0 text-[12px] font-bold text-cyan-400">
            {Number(mana).toLocaleString()} M
          </span>
        </div>
      </button>
      {open && <ManaModal mana={mana} onClose={() => setOpen(false)} />}
    </section>
  );
}
