# immersionlog

An open-source, ad-free Japanese immersion tracker — **Toggl for immersion, with a shared library, linguistic difficulty data, auto-tracking tools, study SRS, and a learner community built around it.**

One account tracks everything you consume in Japanese — anime, manga, visual novels, light novels, books, graded readers, movies, series, YouTube, podcasts, drama CDs, and games — with language-learning metrics layered on top: **hours, native units, characters, lookup pace, streaks, XP levels, goals, rankings, and clubs**.

- **Live site:** <https://immersionlog.com>
- **License:** [MIT](./LICENSE) — free for anyone to use, self-host, modify, and fork.
- **Integrations:** [Browser Extension (v2.0)](./extension/README.md) · [mpv Lua Plugin](./integrations/mpv/immersionlog.lua)

---

## Features

### Tracking, Library & Discovery

- **Toggl-style Timer & Calendar (`/dashboard`):** One command bar searches your library, recent labels, or external catalogs (AniList, VNDB, TMDB, Google Books, NDL, Jiten.moe, YouTube), adds titles on the spot, and lets you start a live timer or switch to **Manual** entry (`"45m"`, `"1h30"`, `"1:30"`). Entries render as a list (continue, log again, edit, delete) or a weekly calendar grid. Press **`N`** anywhere to track time.
- **Library & Auto-Progress (`/library`):** Status tracking (`planning`, `in_progress`, `paused`, `finished`, `dropped`), progress in native units capped at known totals, ratings, and notes. Logging sessions bumps progress automatically and marks a title finished when you hit the total.
- **Readable Slugs & Public Catalog (`/media/[slug]`, `/titles`, `/titles/[slug]`):** Titles get clean URLs including Japanese slugs (for example `/media/先輩はおとこのこ`), browsable in `/titles` with filters for medium, length band (`short`, `medium`, `epic`), **Voiced VNs**, genre/tag chips, and Jiten difficulty.
- **Discover (`/discover`):** Curated rails from AniList, VNDB, and Jiten.moe with "In library" indicators; clicking a title opens its detail page rather than silently adding it to planning.

### Auto-Tracking & Tool Integrations

- **Browser Extension v2.3 (`extension/`, Chrome & Firefox MV3):** Toolbar timer plus curated auto-tracking with idle gating, offline queueing, and passive Yomitan lookup counting across **YouTube, Netflix, Crunchyroll, asbplayer, Ttsu Reader, Syosetu, Kakuyomu, MangaDex**, and opt-in local **Mokuro** readers. See [extension/README.md](./extension/README.md).
- **mpv Plugin ([integrations/mpv/immersionlog.lua](./integrations/mpv/immersionlog.lua)):** Official Lua script that detects playback state and sends timed sessions straight to your account using a scoped `ilx_...` key.
- **Texthooker (`/texthooker`):** Connects from the browser to **LunaTranslator** (`ws://localhost:2333/api/ws/text/origin`) or **Textractor** (`ws://localhost:6677`), counts characters (excluding whitespace and punctuation), tracks active reading time with idle exclusion, counts passive Yomitan lookups, and saves sessions with one click. Nothing about your game text leaves the browser until you save.
- **AnkiConnect:** Connects directly from your browser to local Anki Desktop to inspect daily reviews, study time, due cards, mature cards (`21d+`), and a 7-day trend, with one-click session logging.
- **Webhook API & Claude / MCP Connector:** Manage scoped `ilx_...` API keys in **Settings → Integrations** for `POST /api/ext/webhook` (Ttsu Reader, Mokuro, Yomitan, or custom scripts), or connect Claude via OAuth on `/api/mcp`. The MCP server (`src/lib/mcp-tools.ts`, `src/lib/mcp/`) covers stats, library, goals and study, and recommends titles: learner profile, personal recommendations, Discover search and shelves, title details, comparisons, immersion ladders, tags and community lists. With the `lists` scope it also creates and edits the user's own lists (`src/lib/mcp/list-tools.ts`).

### Media Sources & List Migration

- **Search & Paste-a-Link Importers (`src/lib/sources/`):** Paste URLs from 25+ sources to auto-fill metadata, covers, totals, and Jiten cross-links:
  - **Anime, Manga & Media:** AniList, MyAnimeList (Jikan), TMDB, IMDb, YouTube, Spotify, Podcast RSS feeds (with episode `<itunes:duration>` parsing).
  - **Visual Novels, Games & Drama:** VNDB, Jiten.moe, Erogamescape (median playtime & cross-links), DLsite, DMM Games, Backloggd.
  - **Web Novels, Books & Doujinshi:** Syosetu (`ncode.syosetu.com` / `novel18`), Kakuyomu, Aozora Bunko (Shift_JIS decoding + ruby-stripped exact character counts), pixiv Novels & Comics, MangaDex, BOOTH, Melonbooks, Toranoana, BOOK☆WALKER (with volume routing), コミックシーモア, 少年ジャンプ+, Bookmeter, Google Books, and NDL Search.
- **Bulk List Importers & Backups:** Migrate existing histories from **AniList**, **MyAnimeList (username or XML export)**, **VNDB user lists**, **LearnNatively**, **Bookmeter**, and **Toggl / CSV**, plus full JSON export & restore.

### Difficulty Ratings & Reports (`/stats`)

- **Linguistic Difficulty + Community Elo:** Titles linked to **Jiten.moe** surface character/word counts, unique kanji, dialogue ratio, speech speed (`mora/min`), and Jiten's difficulty score alongside community difficulty votes and pairwise Elo comparisons (`/compare`).
- **Expanded Analytics (`/stats`):**
  - Summary & Detailed views across day, week, month, year, 30 days, all time, or custom date ranges (with CSV export).
  - Daily/weekly/monthly stacked time charts, category/medium/title breakdowns, time-of-day & day-of-week distributions, and an annual activity heatmap.
  - **Reading Speed & Pace:** Chronological reading speed trend plus per-medium pace (`chars/h`, `pages/h`, `lookups/min`).
  - **Difficulty & Speech Profile:** Jiten difficulty comfort zone across finished/active titles and spoken speed profile (`mora/min`).
  - **Session Depth & Forecasts:** Session length distribution, longest streak, level progress (`1 XP/min`), milestone ETA projections, library completion summary, and Kanji SRS snapshot.

### Study Tools (Separate from Immersion XP)

- **Grammar SRS (`/grammar`):** 5 JLPT decks — **N5 (137), N4 (111), N3 (142), N2 (137), N1 (188)** (715 points total) — arranged in progressive stages. Reviews use fill-in-the-blank sentences with romaji/kana input, conjugation validation (`src/lib/conjugation.ts`), near-miss nudges, and typo undo. Deck lists and point pages are public at `/grammar/n5` through `/grammar/n1`.
- **Kanji SRS (`/kanji`):** All **2,136 jōyō kanji** grouped by grade (`grade-1`–`grade-6`, `secondary`), testing meaning, on'yomi, and kun'yomi.
- **Grammar Course, Guide & Drills:** Step-by-step Japanese grammar course (`/grammar-guide`), public learning guide (`/guide`), and no-account practice tools (`/tools`: kana quiz, conjugation drill, reading speed test).
- Grammar and kanji SRS are strictly study tools — they never create immersion sessions or grant immersion XP.

### Community, Clubs & Shareables

- **Customizable Public Profiles (`/u/[username]`):** Custom avatar/banner art, currently consuming shelf, journal posts (`/u/[username]/posts/[slug]`), **3×3 Favorites** showcase with **one-click PNG export**, **Seasonal 3×3 Immersion Bingo** with PNG export, **Finished Title** share cards, report cards, and an embeddable SVG stats card.
- **Social & Moderation:** Activity feed (global or following), follows, kudos on sessions and posts, comments on sessions/posts, spoiler-tagged media reviews, and `/admin` moderation queue.
- **Clubs (`/clubs`):** Public or invite-code private clubs (up to 100 members) with member leaderboards, shared pick voting, weekly reading schedules, per-member completion check-ins, and spoiler-gated discussion threads per week.
- **Rankings (`/ranking`):** Global, following-only, and per-medium leaderboards (week / month / year / all time), with privacy opt-out in Settings.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Server Actions) · React 19 · TypeScript
- **UI:** Tailwind CSS v4 · shadcn/ui (Base UI primitives) · Lucide icons · GSAP
- **Database:** Drizzle ORM · PostgreSQL (Neon/Postgres in production, embedded [PGlite](https://pglite.dev/) locally with zero external setup)
- **Auth & Email:** Better Auth (email/password + optional Google OAuth) · Resend
- **Testing & Quality:** Vitest · ESLint 9 · `tsc --noEmit`

---

## Getting Started (Local Development)

**Prerequisites:** Node.js 20+ and `pnpm` 10+.

```bash
git clone https://github.com/pnotisdev/immersionlog.git
cd immersionlog
pnpm install
cp .env.example .env.local
```

Generate and set `BETTER_AUTH_SECRET` in `.env.local`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Push the schema and start the dev server:

```bash
pnpm db:push     # creates ./.pglite locally when DATABASE_URL is unset
pnpm dev         # http://localhost:3000
```

### Local PGlite Note

When `DATABASE_URL` is unset, the app uses an embedded Postgres database inside `./.pglite`. PGlite is **single-process**: stop `pnpm dev` before running `pnpm db:push`, `pnpm db:generate`, or `pnpm build`, otherwise `./.pglite` can be corrupted (if that happens, remove `./.pglite` and run `pnpm db:push` again).

### Demo Data

Community feeds, rankings, and clubs look sparse with one user, so a demo seeder is included:

```bash
pnpm seed:demo            # creates demo members, real AniList/VNDB covers, sessions, follows, kudos, and a club
pnpm seed:demo --reset    # deletes previously seeded demo members first
```

Seeded accounts use `<handle>@demo.immersionlog.com` with password `immerse-demo-2026`. Never run `pnpm seed:demo` against a production database.

---

## Environment Variables

See [`.env.example`](./.env.example) for full comments and defaults.

| Variable | Required | Description |
|---|---|---|
| `BETTER_AUTH_SECRET` | **Yes** | Session signing secret (32 random bytes, base64) |
| `BETTER_AUTH_URL` | **Yes** | Public app origin (`http://localhost:3000` locally) |
| `DATABASE_URL` | Production | Postgres connection string (omit locally for embedded PGlite) |
| `DB_POOL_MAX` | Optional | Max Postgres connections per Node process (`postgres` pool; default `5`) |
| `NEXT_PUBLIC_SITE_URL` | Recommended | Canonical public origin for sitemap, robots, OG URLs; falls back to `BETTER_AUTH_URL` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Optional | Enables "Continue with Google" OAuth (`${BETTER_AUTH_URL}/api/auth/callback/google`) |
| `RESEND_API_KEY` | Optional | Email verification, password reset, and recaps; unset logs emails to console in dev |
| `EMAIL_FROM` | Optional | Verified Resend sender (`"immersionlog <onboarding@resend.dev>"` by default) |
| `CRON_SECRET` | Optional | Shared secret for `/api/cron/weekly-recap` (`?secret=` or `Authorization: Bearer ...`) |
| `ADMIN_EMAILS` | Optional | Comma-separated emails always granted admin access (`src/lib/admin.ts`) |
| `TMDB_API_KEY` | Optional | Enables movie/series search and IMDb-via-TMDB resolution |
| `GOOGLE_BOOKS_API_KEY` | Optional | Optional quota boost for Google Books search (also falls back to NDL Search) |
| `YOUTUBE_API_KEY` | Optional | Enriches YouTube links beyond oEmbed with video duration, publish date, and description |
| `MCP_EXTRA_REDIRECT_URIS` | Optional | Extra comma-separated exact OAuth redirect URIs allowed for `/api/mcp` |
| `GOOGLE_SITE_VERIFICATION` / `BING_SITE_VERIFICATION` | Optional | Search Console / Bing Webmaster HTML verification meta tags |
| `NEXT_PUBLIC_UMAMI_WEBSITE_ID` | Optional | Injects same-origin `/umami/script.js` analytics when set |
| `ENABLE_JPDB` | Optional | Set `1` to show link-out JPDB controls on media pages (JPDB is never scraped) |
| `DMM_ALLOW_ADULT` | Optional | Set `1` to accept `dlsoft.dmm.co.jp` links (DMM requires a Japan IP and blocks adult covers) |

> **Note on scrapers:** AniList, VNDB, Jiten.moe, NDL, and basic YouTube oEmbed require no keys. Paste-a-link importers outside API sources parse HTML (`src/lib/sources/*.ts`) and fall back to the manual add form when a site blocks or changes markup. Run `LIVE=1 pnpm test` to smoke-test live importers.

---

## Scripts & Production Deployment

| Script | Purpose |
|---|---|
| `pnpm dev` | Start Next.js development server |
| `pnpm build` / `pnpm start` | Production build and server (`127.0.0.1`) |
| `pnpm deploy` | Zero-downtime Blue-Green deployment via `scripts/deploy.sh` |
| `pnpm lint` | Run ESLint across the repository |
| `pnpm typecheck` | Run `tsc --noEmit` |
| `pnpm test` | Run Vitest unit tests (set `LIVE=1 pnpm test` for live scraper smoke checks) |
| `pnpm db:push` | Push Drizzle schema directly (local dev) |
| `pnpm db:generate` / `pnpm db:migrate` | Generate and apply SQL migrations in `drizzle/` |
| `pnpm db:studio` | Open Drizzle Studio |
| `pnpm seed:demo` | Seed local demo community (`--reset` to clean up) |
| `pnpm backfill:usernames` / `pnpm backfill:slugs` | One-off backfill scripts for handles and media slugs |
| `pnpm resolve:link-labels` | Resolve saved URL labels into media entries |
| `pnpm email:first-log` | Run the first-log nudge email job |
| `pnpm sync:jiten` | Sync/update the local Jiten.moe mirror |
| `pnpm sync:vndb` | Sync/update the local VNDB mirror (`vndb_vns`) |
| `pnpm import:jpdb <file>` | Offline import of an authorized local JPDB JSON/CSV export (`--apply` to write) |

### Zero-Downtime Blue-Green Deployment

Production uses `scripts/deploy.sh` (`pnpm deploy`) to alternate between `immersionlog-blue` (`127.0.0.1:3001`, `.next-blue`) and `immersionlog-green` (`127.0.0.1:3003`, `.next-green`) using `NEXT_DIST_DIR`:

1. Runs database migrations (`pnpm db:migrate` when migrating) and builds the inactive slot (`NEXT_DIST_DIR=.next-<target>`).
2. Starts/reloads the inactive PM2 process and health-checks `/` and `/titles` before switching traffic.
3. Atomically updates the nginx upstream (`/etc/nginx/conf.d/immersionlog-upstream.conf`), reloads nginx, drains the old slot for 3 seconds, and saves PM2 state.

### Jiten.moe Catalog Mirror

Jiten deck search, sub-decks, and automatic cross-linking (`autoLinkJiten`) read from a local Postgres mirror (`jiten_decks`, `jiten_deck_links`, `jiten_sync_state`) rather than querying `api.jiten.moe` on every page load:

- `pnpm sync:jiten` performs an incremental sync (checkpointed per page and resumable on interruption, with `429`/`5xx` backoff). Pass `--full` for a complete sub-deck crawl or `--refresh-media-items` to propagate updated metrics and cross-links.
- Schedule syncs via `scripts/run-jiten-sync.sh` from cron rather than an HTTP request.
- **JPDB policy:** Immersionlog never scrapes JPDB because JPDB's terms forbid automated access; `pnpm import:jpdb` only reads an authorized local file into `jpdb_decks`, and media links remain link-out only behind `ENABLE_JPDB=1`.

### VNDB Mirror

Discover's visual novel explorer and title pages read VNDB data (voice tiers, length, tags, screenshots, relations, 18+ flags) from `vndb_vns`, never from `api.vndb.org` on a page load:

- `pnpm sync:vndb` mirrors every VN linked by Jiten, every VN in `media_items`, and the 500 most-voted Japanese VNs, refetching rows older than 14 days (`--max-age-days`). It then refreshes `media_items.metadata`. `--help` lists the options; `--dry-run` writes nothing.
- **Run it once before deploying a version that needs it.** Visual novels that aren't mirrored yet count as unverified and stay hidden from members (and visitors) who haven't turned 18+ titles on.
- Schedule it weekly from cron via `scripts/run-vndb-sync.sh`.

**18+ content:** `metadata.adult` means the work is 18+; `metadata.explicitCover` means the picture is. Explicit covers carry `#adult` (blurred by CSS), safe covers of 18+ works carry `#r18` (not blurred), and `publicCover()` refuses both for anything public or server-rendered.

---

## Project Layout & Data Model

```text
immersionlog/
├── drizzle/               # SQL migrations (0000 .. 0026+)
├── extension/             # Browser extension v2.0 (Chrome & Firefox MV3, zero build deps)
├── integrations/mpv/      # Official mpv Lua auto-tracking script
├── scripts/               # Blue-green deploy, Jiten sync, backfills, demo seeder
└── src/
    ├── actions/           # Server Actions (sessions, library, clubs, grammar, kanji, reviews, ...)
    ├── app/               # App Router pages: (app), (profile), (auth), (legal), api/
    ├── components/        # UI components (dashboard, media, stats, grammar, kanji, marketing, ...)
    ├── db/schema/         # Modular Drizzle schemas
    └── lib/               # Sources/importers, grammar/kanji SRS, stats/insights, SEO, auth
```

### Core Schema Groups (`src/db/schema/`)

- `app.ts`: `media_items` (deduplicated on `(source, source_id)` with unique `slug`), `library_entries`, `immersion_sessions`, `active_timers`, `goals`, `user_avatars`, `user_banners`
- `difficulty.ts` & `reviews.ts`: `media_difficulty_votes`, `media_difficulty_comparisons`, `media_difficulty_ratings` (Elo), `media_reviews` (with spoiler flags)
- `social.ts` & `posts.ts`: `follows`, `session_kudos`, `session_comments`, `posts`, `post_images`, `post_kudos`, `post_comments`, `post_reports`
- `clubs.ts`: `clubs`, `club_members`, `club_picks`, `club_pick_votes`, `club_schedule_weeks`, `club_schedule_checkins`, `club_schedule_comments`
- `grammar.ts` & `kanji.ts`: `grammar_progress`, `grammar_reviews`, `grammar_settings`, `kanji_progress`, `kanji_reviews`, `kanji_settings`
- `jiten.ts`, `milestones.ts`, `oauth.ts`, `cache.ts`, `auth.ts`: Jiten mirror, `jpdb_decks`, unlocked milestones, MCP OAuth clients/codes/grants, cache entries, Better Auth tables + extension API keys (`ilx_...`)

Time in minutes is the universal denominator across all media; native units stay per-medium, and calendar days bucket in each user's configured timezone. Grammar decks and lessons live in code under `src/lib/grammar/decks/` and are verified structurally by `src/lib/grammar/decks.test.ts` (furigana alignment, conjugation answers, and kana near-misses).

---

## Using, Forking & Contributing

You are free to:

- **Use** the hosted instance at <https://immersionlog.com> or run your own private/community instance.
- **Fork & modify** the codebase for your own study group, custom trackers, or new features — no permission needed beyond preserving the MIT license notice.
- **Contribute** bug fixes, importer repairs (Japanese storefront DOMs change often), new media sources, study content, or UI improvements via issues and pull requests.

Before opening a pull request, please verify:

```bash
pnpm lint
pnpm typecheck
pnpm test
```

If you modify or add an HTML/API importer in `src/lib/sources/`, add trimmed test fixtures under `src/lib/sources/__fixtures__/` and verify `LIVE=1 pnpm test` passes when hitting live endpoints.

---

## License & Credits

- **License:** Released under the [MIT License](./LICENSE).
- **Third-Party Code & Data Attributions:**
  - Select importer structure and field mapping helpers in `src/lib/sources/` (`backloggd.ts`, `bookmeter.ts`, `bookwalker.ts`, `cmoa.ts`, `dmm.ts`, `html.ts`, `imdb.ts`, `jiten.ts`, `jiten-deck.ts`, `shonenjumpplus.ts`) include code adapted from [Kechimochi](https://github.com/Morgawr/kechimochi), MIT License, Copyright (c) 2026 Federico "Morg" Pareschi.
  - Kanji dictionary metadata is sourced from **KANJIDIC2** (Electronic Dictionary Research and Development Group) via kanjiapi.dev, used under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  - Learning guide photos in `public/guide/` are openly licensed Wikimedia Commons assets attributed in [`GUIDE_IMAGE_CREDITS`](./src/components/guide/figures.tsx).
  - Linguistic difficulty and catalog metadata is powered by [Jiten.moe](https://jiten.moe), [AniList](https://anilist.co), [VNDB](https://vndb.org), [TMDB](https://www.themoviedb.org), [Aozora Bunko](https://www.aozora.gr.jp), and each respective source platform.

## Listening reports and vocabulary

Apply migrations `0029_listening` and `0030_vocabulary_readings` with `pnpm db:migrate` before serving this release. The extension archives in Settings and `extension/dist/` use 2.3.0. Older extension versions can log time but cannot supply played intervals. Existing sessions keep their original completion status.

- In Reports, choose a week, month or custom period. Speech pace and difficulty weight measured titles by time. Completion in the report covers that period, while auto-finish uses the union of played intervals across the learner's history. Replays contribute time and vocabulary. The 90% threshold is for individual YouTube videos only.
- On linked anime and series pages use **Find episode runtimes** to select a Jiten episode or TMDB season. RSS episode logging uses publisher durations and can process Japanese VTT, SRT or plain text from approved feed hosts. Log a full episode only if you watched or listened to it in full.
- In `/stats/vocabulary`, review encountered forms, paste known and studying lists, or choose a word field for each Anki note type. Mature cards go to Known and other reviewed cards go to Studying. Saving replaces the lists. Clearing both disables personalized matching. The Discover filters match dictionary forms by occurrence, including kana spellings of words written in kanji, against up to 250 recent public videos with indexed Japanese captions. A missing word is simply absent from the known list.
- Playback records and vocabulary lists are private and included in the JSON account export. Deleting a session removes its samples. Shared YouTube title profiles contain word frequencies. Raw transcript text is processed transiently by the server.
