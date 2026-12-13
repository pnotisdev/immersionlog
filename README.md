# immersionlog

One account to track everything you consume in Japanese — anime, manga, visual novels, light novels, books, movies, series, YouTube, podcasts, drama CDs, games — with the language-learning metrics layered on top: **hours, characters, streaks, levels, goals, rankings and clubs**.

Think Toggl for immersion, with a library attached.

## What it does

- **A Toggl-style tracker on Home.** One bar: type what you're watching or reading — it finds your library, recent free-text labels, or a new title on AniList / VNDB / TMDB / Google Books (Jiten.moe for games and drama CDs), added to your library on the spot — then press ▶ to time it, or switch to **Manual** and enter date, start, duration ("45m", "1h30", "1:30") and amount for time you already spent. Below it, your entries as a list (continue ▶, log again, edit, delete) or a week **calendar** where you click a block to edit it or an empty slot to log time there. Press **N** anywhere to track time.
- **Paste a link** to add a title from AniList, YouTube (videos, shorts, live), Jiten.moe, IMDb (resolved through TMDB), Bookmeter, BOOK☆WALKER (with volume routing), コミックシーモア, 少年ジャンプ+, Backloggd or DMM Games. The server reads the page, shows a preview, and adds it; if a page can't be read, the manual form opens pre-filled. A supported link saved as a session's label without being read first is resolved on save.
- **Jiten.moe stats on any title**: link a Jiten deck (or one of its volumes/episodes) from a media page to show character and word counts, unique kanji and Jiten's difficulty estimate next to the community vote. A VN with no known length gets its character count as the total.
- **Library** with status (planning / in progress / paused / finished / dropped), progress in native units capped at the known total, ratings, notes. Sessions bump progress automatically; hitting the total auto-finishes.
- **Reports**: Summary and Detailed, for any day, week, month, year, 30 days, all time or a custom range, with ‹ › to step back through periods. Time per day/week/month stacked by media category (hover for the breakdown), where the time went by category, type or title with shares, time of day, day of week, highlights (best day, longest session, reading speed, amounts), month vs last, heatmap. Detailed lists every entry, editable, with CSV export.
- **Progression**: XP (1 XP per minute, so every medium is worth the same), overall / reading / listening levels, current and longest streak, daily averages, reading speed (chars/hour), month-over-month comparison.
- **Goals**: "1000 hours in 2026", "2M characters of VNs this month" — any metric, any medium, any period, with an on-pace marker.
- **Discover**: trending anime, manga and light novels from AniList plus the most-voted visual novels from VNDB, with cover art. Tap a cover and it lands in your library.
- **Community**: an activity feed (everyone, or just the people you follow), follows, kudos on sessions, a member directory, and public profile pages showing what someone is on right now.
- **Ranking**: global and per-medium leaderboards (week / month / year / all time), rankable against everyone or only the people you follow; opt out in settings.
- **Clubs**: public or private (join code), tagged, up to 100 members, member leaderboard, and voting on what to consume together next.
- **Grammar**: a spaced-repetition grammar trainer, with decks for JLPT N5 (137 points), N4 (111 points), N3 (142 points), N2 (137 points) and N1 (188 points), each laid out in stages from easiest to hardest. Learn a few a day (a short explanation, examples with furigana, a quick quiz), then review them as fill-in-the-blank sentences on a growing schedule (4 hours up to 4 months, then "burned"). Type in romaji or kana; near misses (a real alternative, a conjugation slip, は typed as わ) get a nudge instead of a fail, and a typo can be undone. The decks and every point page are public at `/grammar/n5`, `/grammar/n4`, `/grammar/n3`, `/grammar/n2` and `/grammar/n1`. Grammar reviews are study, not immersion: they never create sessions or earn XP.
- **Texthooker**: connect **LunaTranslator** (`ws://localhost:2333/api/ws/text/origin`) or **Textractor** (`ws://localhost:6677`) from the browser; lines stream in, characters and *active* time (idle gaps excluded) are counted, and one click saves the session against your VN.

## Navigation

A sidebar, grouped like Toggl's: **Track** (Timer, Reports, Goals), **Media** (Library, Discover), **Study** (Grammar, Kanji, Learning guide, Practice tools, Texthooker) and **Community** (Activity, Clubs, Ranking). Its top slot is a **Track time** button, or the running timer with pause and stop, on every page. The account menu at the bottom holds your profile, settings and the light / dark / system theme. Below `lg` the sidebar becomes a top bar plus a bottom tab bar (Timer, Reports, a big +, Library, More).

Signed-out visitors get a public landing page at `/` with live community numbers, plus the public guide, tools, title pages and grammar decks; the rest of the app redirects to `/login`.

## Stack

Next.js 16 (App Router, server actions) · TypeScript · Tailwind v4 + shadcn/ui (Base UI) · Drizzle ORM · Postgres (PGlite embedded for local dev) · Better Auth (email + password).

## Getting started

```bash
pnpm install
cp .env.example .env.local   # then set BETTER_AUTH_SECRET (see the file)
pnpm db:push                 # creates ./.pglite with the schema
pnpm dev
```

Open http://localhost:3000, create an account, add something to your library, start the timer.

### Demo data

The community pages are dull with one account, so there is a seeder:

```bash
pnpm seed:demo            # ~9 demo members, real covers from AniList/VNDB, months of sessions, follows, kudos, a club
pnpm seed:demo --reset    # delete previously seeded demo members first
```

Demo accounts are real accounts you can sign in as: `<handle>@demo.immersionlog.com` / `immerse-demo-2026` (handles are printed at the end of the run). They are recognisable by that email domain, which is also how `--reset` finds them — never run the seeder against a production database.

### Environment

| Variable | Required | Notes |
|---|---|---|
| `BETTER_AUTH_SECRET` | yes | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `BETTER_AUTH_URL` | yes | `http://localhost:3000` locally; your public URL in production |
| `DATABASE_URL` | production | Postgres connection string. Unset = embedded PGlite in `./.pglite` |
| `TMDB_API_KEY` | optional | Enables movie/series search. Free at themoviedb.org → Settings → API |
| `GOOGLE_BOOKS_API_KEY` | optional | Books search works without it (rate-limited) |
| `GOOGLE_SITE_VERIFICATION` / `BING_SITE_VERIFICATION` | optional | Search Console / Bing Webmaster ownership meta tags |
| `YOUTUBE_API_KEY` | optional | YouTube links work without it (title, channel, thumbnail via oEmbed); with a Data API v3 key they also get length, publish date and description |
| `ENABLE_JPDB` | optional | `1` shows an "Add JPDB link" control on media pages. Link-out only: JPDB's terms forbid automated access, so it's never fetched |
| `DMM_ALLOW_ADULT` | optional | `1` accepts links to DMM's adult storefront (`dlsoft.dmm.co.jp`). Off by default; DMM covers aren't imported on either host |

AniList, VNDB, Jiten.moe and YouTube (basic) need no keys. With `TMDB_API_KEY` unset, IMDb links fall back to reading the IMDb page itself, which IMDb usually blocks from servers.

**Paste-a-link sources other than Jiten and IMDb scrape HTML** (`src/lib/sources/*.ts`) and will break when those sites change their markup. Failures are logged as `[import] <source> <id> <reason>` and the user falls back to the manual form. `LIVE=1 pnpm test` runs a smoke test against each live site. DMM only serves visitors in Japan, so it can't be read from servers elsewhere.

### Local database (PGlite)

Without `DATABASE_URL` the app uses an embedded Postgres in `./.pglite`. It is **single-process**: stop `pnpm dev` before running `pnpm db:push`, `pnpm db:generate` or `pnpm build`, otherwise the data directory can be corrupted (delete `./.pglite` and push again if that happens).

### Scripts

| Script | |
|---|---|
| `pnpm dev` | dev server |
| `pnpm build` / `pnpm start` | production |
| `pnpm db:push` | apply the Drizzle schema (dev) |
| `pnpm db:generate` / `pnpm db:migrate` | SQL migrations for production |
| `pnpm db:studio` | Drizzle Studio |
| `pnpm seed:demo` | demo community (see above) |
| `pnpm lint` / `pnpm typecheck` | |
| `pnpm test` | unit tests (vitest; parsers run on trimmed fixtures in `src/lib/sources/__fixtures__`) |
| `LIVE=1 pnpm test` | also hit each import source once (skipped by default) |
| `pnpm sync:jiten` | mirror the Jiten.moe catalog into Postgres (see below; `--help` for options) |
| `pnpm import:jpdb <file>` | offline import of JPDB stats from a local JSON/CSV file you're authorized to use (`--apply` to write) |

### Jiten.moe catalog mirror

Jiten search, sub-deck listing, deck links and paste-a-link imports read a local mirror (`jiten_decks`, `jiten_deck_links`, `jiten_sync_state`; `src/db/schema/jiten.ts`) instead of calling `api.jiten.moe` per request. The live API is only used while the mirror is empty (a fresh dev database) or for a deck it doesn't have yet, and what it returns is written through. The mirror is kept out of `media_items`, so it never adds pages to `/titles` or the sitemap; a deck only becomes a title when someone adds or links it.

- `pnpm sync:jiten` (incremental) pages the whole deck list (~400 requests) and the sub-decks of decks that are new, changed their sub-deck count, or are older than `--max-age-days` (30). `--full` re-pages every deck's sub-decks; the first full sync is ~20k decks plus sub-decks and takes hours at the default 400 ms between requests.
- Runs are resumable: every page is checkpointed, so rerunning after an error or Ctrl-C continues where it stopped. 429/5xx answers back off (honouring `Retry-After`); after repeated failures the run stops with the checkpoint saved.
- `--refresh-media-items` then updates `metadata.jiten` on linked items and links external items (AniList, MAL, VNDB, TMDB, Syosetu, …) whose id appears in a deck's cross-links. Imports do the same on the fly (`autoLinkJiten`). A deck a user unlinks by hand is never auto-linked back.
- Schedule it with `scripts/run-jiten-sync.sh` from cron (example lines in the script), not an HTTP endpoint: a sync can outlast any request timeout.

JPDB is never fetched (its terms forbid automated access): `pnpm import:jpdb` only reads a local file into `jpdb_decks`, and JPDB stays link-out only behind `ENABLE_JPDB`.

## Data model

```
media_items          shared across users; deduplicated on (source, source_id); cover + banner art
library_entries      user × item: status, progress (native unit), rating, notes
immersion_sessions   the core primitive: started_at, duration, optional item, optional amount + unit
active_timers        one running timer per user
goals                metric (time | unit), optional media type, date range, target
follows              directed, no approval; private profiles never appear in feeds or rankings
session_kudos        one heart per (session, user)
clubs / club_members / club_picks / club_pick_votes
grammar_progress     user × grammar point: stage (1-10, 11 = burned), next review, streak, right/wrong counts
grammar_reviews      append-only log of answered reviews (stats, heatmap, undo)
grammar_settings     daily new-point limit, review batch size, furigana and translation toggles
```

Time is the common denominator (all sessions have a duration); native units stay per-medium. Days are bucketed in the **user's timezone** (captured at signup, editable in settings).

## Grammar notes

Grammar content lives in code, not the database: `src/lib/grammar/decks/` holds each deck (points are written by topic in section files under `decks/n5/`, `decks/n4/`, `decks/n3/`, `decks/n2/` and `decks/n1/`, and each deck file lists them in learning-order stages, easiest first; `deck()` refuses a point that is missing from the stages or placed twice), written with the helpers in `src/lib/grammar/build.ts`. Each sentence is written twice, in normal Japanese and in kana, with the tested part in braces (`窓を{開けてください}。` / `まどを{あけてください}。`); furigana is aligned from the pair. Where a point is a verb or adjective form, accepted answers come from the conjugation engine (`src/lib/conjugation.ts`) rather than being listed by hand. Near misses are written in normal Japanese; their kana spellings, which is what romaji typing produces, are worked out from the decks' own furigana (`src/lib/grammar/spellings.ts`), and the deck test fails if one can't be. The database only stores each user's progress against the stable point and sentence ids.

To add a level (N1), write a deck file and add it to `DECKS` in `src/lib/grammar/decks/index.ts`; routes, sitemap, the learn queue and stats all read from that list. `src/lib/grammar/decks.test.ts` checks every entry (unique ids, markup, furigana alignment, accepted answers, near misses, related ids). Append new sentences at the end of a point so existing sentence ids don't shift.

The schedule (`src/lib/grammar/srs.ts`) and answer checking (`src/lib/grammar/check.ts`) are pure and unit-tested; the server actions in `src/actions/grammar.ts` are the only place stages change, and they never take a stage or due time from the client.

## Texthooker notes

The Texthooker page opens a WebSocket **from your browser to your own machine**; nothing about your game text touches the server until you press *Save session*. Each message is treated as one line (plain text, or JSON with a `text` field). Characters are counted excluding whitespace and punctuation. Gaps between lines longer than the idle threshold (default 3 min) are not counted as reading time.
