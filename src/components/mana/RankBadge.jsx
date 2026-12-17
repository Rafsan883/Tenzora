import { useNavigate } from "react-router-dom";
import { manaRankOf } from "./ManaSection";

// Achievement badge beside a username — exactly like the reference:
// ONLY a small (~20px) emblem immediately right of the name. No pill,
// no border, no Mana number, no label. The emblem continuously floats
// and pulses with a soft glow (reduced-motion safe). Clicking it opens
// that user's public profile (/user/<profileId>), never the
// surrounding post/comment. Rank comes from the author's real current
// server-side Mana — nothing is stored on the device.
const RANK_HEX = {
  "Newbie": "#a1a1aa",
  "Side Character": "#22d3ee",
  "Casual Watcher": "#f87171",
  "Seasonal Viewer": "#34d399",
  "Certified Weeb": "#fb923c",
  "Ascended Weeb": "#f5b921",
};

const BADGE_CSS = `
@keyframes tz-rank-float {
  0%, 100% { transform: translateY(0) scale(1); filter: drop-shadow(0 0 2px var(--tz-rank-glow)); }
  50% { transform: translateY(-3px) scale(1.08); filter: drop-shadow(0 0 6px var(--tz-rank-glow)); }
}
.tz-rank-badge { line-height: 0; cursor: pointer; background: none; border: none; padding: 0; }
.tz-rank-badge .tz-rank-emblem {
  display: inline-block;
  animation: tz-rank-float 2.6s ease-in-out infinite;
  will-change: transform, filter;
}
.tz-rank-badge:hover .tz-rank-emblem, .tz-rank-badge:focus-visible .tz-rank-emblem {
  animation-duration: 1.1s;
}
@media (prefers-reduced-motion: reduce) {
  .tz-rank-badge .tz-rank-emblem { animation: none; }
}`;

// Golden winged emblem for the top rank (own artwork, drawn as SVG so
// it stays crisp at 20px): layered wings around a crowned shield.
function AscendedEmblem() {
  return (
    <svg width="22" height="22" viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="tz-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe9a3" />
          <stop offset="45%" stopColor="#f5b921" />
          <stop offset="100%" stopColor="#b97a08" />
        </linearGradient>
      </defs>
      <path d="M22 20 L4 10 L9 20 L3 19 L10 27 L5 28 L14 34 L22 30 Z" fill="url(#tz-gold)" opacity="0.95" />
      <path d="M26 20 L44 10 L39 20 L45 19 L38 27 L43 28 L34 34 L26 30 Z" fill="url(#tz-gold)" opacity="0.95" />
      <path d="M24 8 L33 12 V24 C33 32 29 37 24 40 C19 37 15 32 15 24 V12 Z" fill="url(#tz-gold)" stroke="#8a5a05" strokeWidth="1.4" />
      <path d="M18 22 L20 15 L23 19 L24 13 L25 19 L28 15 L30 22 Z" fill="#7c4d03" />
      <circle cx="24" cy="27" r="3" fill="#fff3c4" />
    </svg>
  );
}

export default function RankBadge({ mana, profileId, username, className = "" }) {
  const navigate = useNavigate();
  const total = Math.max(0, Math.floor(Number(mana) || 0));
  const { current } = manaRankOf(total);
  const color = RANK_HEX[current.name] || "#f5b921";
  const target = profileId || username;
  if (!target) return null;
  const isTop = current.name === "Ascended Weeb";
  return (
    <>
      <style>{BADGE_CSS}</style>
      <button
        type="button"
        title={`${current.name} • ${total.toLocaleString()} M — view public profile`}
        aria-label={`${current.name}, ${total.toLocaleString()} Mana. View public profile`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          navigate(`/user/${target}`);
        }}
        className={`tz-rank-badge inline-flex shrink-0 items-center ${className}`}
        style={{ "--tz-rank-glow": `${color}cc` }}
      >
        <span className="tz-rank-emblem" aria-hidden="true">
          {isTop ? (
            <AscendedEmblem />
          ) : (
            <span style={{ color, fontSize: 17, lineHeight: 1, textShadow: `0 0 6px ${color}` }}>
              {current.icon}
            </span>
          )}
        </span>
      </button>
    </>
  );
}
