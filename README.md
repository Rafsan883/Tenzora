<p align="center">
  <img src="public/logo.png" alt="TenZora Logo" width="200" />
</p>

# <p align="center">🎌 TenZora — The Next-Gen Anime Experience 🎌</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-blue?style=for-the-badge&logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite" alt="Vite" />
  <img src="https://img.shields.io/badge/Cloudflare-Pages%20%2B%20Workers-F38020?style=for-the-badge&logo=cloudflare" alt="Cloudflare" />
  <img src="https://img.shields.io/badge/MongoDB-Atlas-47A248?style=for-the-badge&logo=mongodb" alt="MongoDB" />
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js" alt="Node.js" />
</p>

<p align="center">
  <strong>Live:</strong> <a href="https://tenzora.pages.dev">tenzora.pages.dev</a>
</p>

> [!CAUTION]
> **Self-hosting this application is strictly limited to personal use only.** Commercial utilization is prohibited, and the inclusion of advertisements on a self-hosted copy may lead to serious consequences, including potential site takedown measures.

---

## 🌌 Overview

**TenZora** is a fast, premium anime discovery and watching platform built with React 19 + Vite on Cloudflare Pages, with backend services running on Cloudflare Workers and user data in MongoDB Atlas. It combines AniList metadata, TMDB artwork, a server-rendered SEO catalog in Cloudflare D1, real-time community features, AI recommendations, and a gamified Mana/rank system — all designed to run on free tiers without sacrificing speed or reliability.

Recent development (December 2026) moved the whole stack from Render/Vercel-era hosting to Cloudflare, rebuilt account security with email verification, added a full Mana economy, redesigned the profile/public-profile experience, and made SEO fully automatic.

---

## ✨ Features

### 🎬 Discovery & Watching
- Dynamic home page: hero carousel, trending, Top Airing / Upcoming, Top Movies, New Releases, Most Viewed (Day / Week / Month), Just Completed, and a personalised **For You** row
- Per-anime faded banner artwork on home list rows (each row shows that anime's own banner)
- **Browse** with universal search and filters: Types, 41 Genres (include/exclude), Status, Season, Year, Country, Language (Sub/Dub), Exclude-my-list, 18+ toggle — with glassmorphism dropdown panels
- Anime details with TMDB hero backdrop/logo (animation-verified matching, so live-action adaptations never leak in), episode lists, characters, staff, relations, recommendations, and next-episode countdown timer
- Native HLS player with intro/outro skip, subtitle tracks, resume playback, and server selection (Classic Servers + named Nakama server slots)
- **Watch Together** rooms with host-synced playback, member auto-follow of host server/language, and room chat
- Continue Watching + Watch History with exact episode and minute reached, saved server-side for logged-in users

### 🤖 AI
- **AI Chat** with multi-provider fallback chain (Groq → Gemini → Cloudflare Workers AI → rule-based), short replies, and anime cards for any title/genre/mood request
- **For You** recommendations generated from the SEO catalog — zero AI cost, always fresh

### 👤 Accounts & Profiles
- Email/password signup with **mandatory email verification** (hashed single-use tokens, 24h expiry, resend cooldown, anti-enumeration), strong-password enforcement, and duplicate email/username protection
- **Google sign-in** (OAuth + One Tap prompt for new visitors) and Cloudflare Turnstile bot protection
- Full account area with side-scrolling tabs: Profile, Continue Watching, Bookmarks, Notifications, Stats, Import/Export, Settings
- Avatar + animated frame pickers, AniList/Discord connect, title-language (EN/JP) and autoplay preferences
- **Public profile** (`/user/<id>`): banner, Copy profile URL, Overview / Anime List / Activity tabs, Watching Statistics (total anime, episodes, days watched, mean score), **Genre Breakdown** (top genres ranked from your real list) and **Watchlist Distribution** — all computed from real user data
- Import/Export for MAL XML, AniList, and TenZora JSON backup

### 🔮 Mana & Ranks
- Server-side Mana economy stored on the account in MongoDB — the same balance on every device, never device-local
- Earn Mana by watching (+2 per genuine 10 minutes, capped per episode/day), commenting (+5, daily cap), and daily login (+20 + streak bonus)
- Atomic balance updates with an idempotency ledger, so retries, seeks, replays, or two devices can never double-award or lose Mana; legacy accounts start safely at 0
- Six ranks: **Newbie → Side Character (1,000) → Casual Watcher (20,000) → Seasonal Viewer (50,000) → Certified Weeb (100,000) → Ascended Weeb (500,000)**, shown as a ladder + progress line on public and private profiles, with a "Mana & Ranks" modal and an earn-instructions popup

### 💬 Community & Real-Time
- Episode comments with replies, votes, and realtime delivery
- Live Chat and Community posts
- Real-time online-users counter (admin-visible by default, configurable)
- Notifications for follows, replies, and releases

### 🔍 SEO (Fully Automatic)
- Server-rendered pages for anime, episodes, characters, genres, studios, seasons, and hubs
- Cloudflare D1 catalog (9,000+ anime, 120,000+ episodes, 42,000+ characters) synced automatically: airing data every 3 hours, daily discovery, weekly reconcile, daily sitemap precompute
- Self-updating sitemap (150,000+ URLs), correct 404 + noindex for fake slugs, indexable hub pages, canonical/robots handling

### 🎨 UI
- Dark, glassmorphism design with a semi-transparent blurred floating navbar, sticky home sidebar, redesigned menu/genre drawer with genre search, and mobile-first layouts tuned for phones (412px) and desktop
- Maximum-quality artwork: TMDB original backdrops, responsive srcsets, AniList extraLarge covers, lazy loading

---

## 🏗️ Architecture

```text
tenzora/
├── src/                        # ⚛️ Frontend (React 19 + Vite + Tailwind CSS 4)
│   ├── pages/                  # Home, Browse, Watch, AnimeDetails, Profile,
│   │                           # PublicProfile, Schedule, Community, LiveChat, …
│   ├── components/             # Navbar, account shell/sidebar, Mana section,
│   │                           # cards, player, popups, …
│   ├── services/               # API clients (catalog, auth, TMDB matching, …)
│   ├── store/                  # Auth/session state
│   └── constants/              # Genres (41), ranks, …
├── functions/                  # ☁️ Cloudflare Pages Functions (SEO rendering,
│                               #    sitemaps, hubs, catalog APIs, AI endpoints)
├── backend-cf/                 # ☁️ Main backend on Cloudflare Workers
│                               #    (Express in a Durable Object, MongoDB data,
│                               #     auth, watchlist, progress, Mana, community)
├── comment-service/            # 💬 Realtime episode comments (Socket.IO)
├── watch2gether-service/       # 🎬 Watch Together rooms
├── chat-service/               # 💬 Live chat
├── online-server/              # 🟢 Online-users presence
├── scripts/                    # Catalog population, SEO verification, dev runner
├── test/                       # Node test suites (unit + smoke)
├── public/                     # Static assets (logo, icons)
├── vite.config.js              # Build & dev proxy
└── package.json                # Scripts & dependencies
```

### Hosting layout
| Layer | Where it runs |
| :--- | :--- |
| Frontend + SEO rendering | Cloudflare Pages (`tenzora.pages.dev`) |
| Main backend API | Cloudflare Worker (`tenzora-backend`, Durable Object) |
| Comments / Watch Together / Online | Cloudflare Workers |
| SEO catalog | Cloudflare D1 (`tenzora-seo`) + KV sitemap cache |
| User data (accounts, watchlist, progress, Mana) | MongoDB Atlas |
| Metadata / artwork | AniList GraphQL, TMDB, Jikan fallback |

Render is kept only as a cold backup; no live traffic runs there.

---

## 🛠️ Local Development

### Prerequisites
- **Node.js 20.19+**
- A MongoDB Atlas cluster (for backend data)
- API keys as needed: AniList/TMDB (frontend), Resend (verification email), Google OAuth, Cloudflare Turnstile

### Setup
```bash
git clone https://github.com/Rafsan883/Tenzora.git
cd Tenzora
npm install
cp .env.example .env   # fill in your own values — never commit .env
```

### Run
```bash
npm run dev            # Frontend only (Vite, http://localhost:5173)
npm run dev:backend    # Backend core
npm run dev:comment    # Realtime comments
npm run dev:wt         # Watch Together
npm run dev:chat       # Live chat
npm run dev:online     # Online-users server
npm run dev:all        # Everything at once
```

### Test & build
```bash
npm test               # Unit tests
npm run build          # Production build
npm run lint           # ESLint
npm run verify:seo     # SEO deployment checks
```

> **Workflow note:** visual changes are previewed and verified on localhost (desktop + 412px mobile) before anything is pushed to `main`. Production deploys automatically from `main` via Cloudflare Pages.

---

## 🔐 Security Notes
- Passwords are hashed; verification/reset tokens are stored only as SHA-256 hashes and are single-use
- Email verification is required before a password account becomes active; unverified accounts cannot log in
- Legacy/Google accounts are never deleted by cleanup jobs; account migrations are backup-first and tested against pre-feature accounts
- Rate limiting, security headers, JWT auth, and Turnstile on auth endpoints
- Secrets live only in Cloudflare/Render environment settings — never in this repository

---

## 🗺️ Roadmap
- [x] AniList/MAL import & export
- [x] AI recommendations & AI chat
- [x] Community, live chat & Watch Together
- [x] Email verification + Google sign-in
- [x] Mana & ranks economy
- [x] Fully automatic SEO catalog & sitemap
- [x] PWA install support (manifest + service worker, standalone display)
- [x] Episode countdown + release calendar
- [ ] Episode spoiler shield (eye toggle: blur thumbnails & descriptions)
- [ ] Watch order (full franchise chain with CURRENT position, remaining/upcoming)
- [ ] Hide filler button + filler episode marking
- [ ] Notify Me push notifications for new episodes (Web Push, free)
- [ ] Quick Add to watchlist from anime cards
- [ ] Watch-time stats surfaced on profile (easy access)
- [ ] Tier list maker with shareable image
- [ ] Floating mini player (browse while watching; PiP exists)
- [ ] Offline watchlist / PWA offline cache (fix service worker conflict)
- [ ] Per-anime share button (share banner + install prompt exist)
- [ ] RSS feed for new episodes (important)
- [ ] Request an anime button
- [ ] AniList cover image resizing (TMDB resizing exists)
- [ ] Speculation Rules prerender for instant page opens
- [ ] Licensed self-hosted streaming (R2 + adaptive HLS) for owned/licensed content
- [ ] Custom domain cutover (domains owned, not set up yet)
---

## 📜 License / Use
Personal project. Self-hosting is for personal use only (see the caution at the top). Anime metadata and artwork belong to their respective owners (AniList, TMDB, and the original studios/publishers).
