# Kundli Explorer (GRAHA)

Kundli Explorer is an educational Vedic astrology (Jyotish) app. You enter a birth date, time and place; the server computes a sidereal birth chart (Lahiri ayanamsha, whole-sign houses, Vimshottari dasha, current transits) and the UI explains what each placement means, composed from a curated knowledge base. An optional AI tutor (GRAHA AI) answers questions grounded in that chart. It is a learning tool, not a prediction or fortune-telling service.

## Tech stack

- **Next.js 16** (App Router, React 19) + TypeScript
- **Tailwind CSS 4** + CSS custom-property design tokens
- **Swiss Ephemeris** via `sweph` (native Node addon, server-side only). Ephemeris files in `ephe/` (`sepl_18.se1`, `semo_18.se1`, covering 1800 to 2399 CE)
- `geo-tz` + `luxon` for timezone and DST-correct UTC conversion
- Open-Meteo geocoding API (free, no key) for city search, called from the browser
- **Supabase Postgres** via `@supabase/supabase-js` (service-role key, server-side only). No ORM; Prisma has been removed
- **Google Gemini** via `@google/genai`, model set by `GEMINI_MODEL` in `lib/gemini.ts` (currently `gemini-3.8-flash`)
- `three` / `@react-three/fiber` / `drei` for the 3D solar system on the landing page
- `zod` for input validation, `vitest` for tests

## Setup

### Prerequisites

- Node **20.9+** (required by Next 16; `package.json` has no `engines` field)
- Optional: a Supabase project and a Gemini API key (see below)

### Install

```bash
npm install
cp .env.example .env.local   # then fill in values, or leave them empty
```

Leave unused variables empty rather than filled with placeholder text: any non-empty value counts as "configured".

### Environment variables

All are read server-side only. None use the `NEXT_PUBLIC_` prefix, so none are exposed to the browser.

| Name | Required? | Where to get it | Without it |
|------|-----------|-----------------|------------|
| `SUPABASE_URL` | Recommended for production | Supabase Dashboard > Project Settings > API > Project URL (`https://<ref>.supabase.co`) | See "Running without keys" below |
| `SUPABASE_SERVICE_KEY` | Recommended for production (pair with `SUPABASE_URL`) | Supabase Dashboard > Project Settings > API Keys > `service_role` (secret) key | Same as above. Both must be set or Supabase counts as not configured |
| `GEMINI_API_KEY` | Optional | https://aistudio.google.com/app/apikey | GRAHA AI shows as unavailable; `POST /api/graha-ai` returns 503 |
| `GEO_TZ_DATA_PATH` | No | Path to `node_modules/geo-tz/data` | Nothing. `lib/geoTzEnv.ts` sets it automatically at server startup; set it only to override |
| `DATABASE_URL` / `DIRECT_URL` | No | Supabase Dashboard > Connect > connection strings | Only `scripts/applyEngagementMigration.mjs` reads these; the app never does |

### Running without keys

The app boots and degrades gracefully with no keys at all:

- **No Supabase:** chart creation still works. Charts are computed and kept in server memory with an `eph_` id (`lib/ephemeralCharts.ts`), expire after 24h, and are lost on restart or on a different serverless instance. Saved profiles are empty. GRAHA AI and its feedback endpoint need a persisted chart, so they return 404 / 503 for ephemeral charts. Rate limiting falls back to per-instance memory.
- **No Gemini:** `/api/graha-ai/check` returns `{ "available": false }` and the chat panel shows an "unavailable" message. Everything else works.
- `/`, `/chart/sample`, `/explore-3d` and `/api/transits` never need keys.

## Database setup

Supabase project: `kundli-explorer`, ref `wquhomkjpqzzpysvmoaz`, region `ap-south-1`.

Tables used by the app:

| Table | Purpose |
|-------|---------|
| `public."Chart"` | Saved charts (birth data, computed chart JSON, `ownerToken`, interests, depth, intentNote) |
| `public."TutorMessage"` | GRAHA AI conversation history and per-message feedback |
| `public.rate_limit` | Shared rate-limit counters, written by `public.rate_limit_hit()` |

Apply every file in `supabase/migrations/` in filename order (Supabase SQL editor, `supabase db push`, or the Supabase MCP). Currently that is `20261206_rate_limit.sql`, which creates `public.rate_limit` (RLS on, no policies) and the `security definer` function `public.rate_limit_hit`, executable only by `service_role`, and `20261206_enable_rls.sql`, which turns RLS on (no policies) for `Chart` and `TutorMessage`. `20261206_rate_limit.sql` is applied to the live project. `20261206_enable_rls.sql` was applied and then rolled back the same day: production's `SUPABASE_SERVICE_KEY` turned out not to be the service-role key, so RLS blocked every insert. Re-apply it once the real service-role key is set in Vercel.

Notes:

- `Chart` and `TutorMessage` were created outside this repo and have no migration file here. A brand-new project needs them created by hand (column names follow `lib/types.ts`); capturing them as a migration is still to do.
- `scripts/applyEngagementMigration.mjs` is a one-off, already-applied script that adds the engagement columns (`interests`, `depth`, `intentNote`, `rating`, `ratingReason`, `useful`). It is not needed for the live project. To rerun it you need `DIRECT_URL` or `DATABASE_URL` in `.env` and the `pg` package, which is not a project dependency (`npm i --no-save pg`).

## Running

```bash
npm run dev         # dev server (Turbopack) on http://localhost:3000
npm run build       # production build
npm start           # serve the production build
npm test            # vitest run (all tests in __tests__/)
npm run test:watch  # vitest in watch mode
npm run lint        # eslint
```

## Deploying to Vercel

- `vercel.json` sets framework `nextjs` and build command `next build`.
- Set `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` and `GEMINI_API_KEY` in Project Settings > Environment Variables for **both Production and Preview**. Do not set `GEO_TZ_DATA_PATH`.
- Ephemeris data files are bundled into every server function by `outputFileTracingIncludes: { "/**": ["./ephe/**"] }` in `next.config.ts`. Keep `ephe/` committed.
- `sweph` is a native addon: it is listed in `serverExternalPackages`, and every API route declares `runtime = "nodejs"`. Never move chart computation to the Edge runtime.

## Route map

| Route | Description |
|-------|-------------|
| `/` | Landing: 3D solar system hero, onboarding wizard / birth form, saved profiles (when Supabase is configured) |
| `/chart/[id]` | Chart Explorer with Chart, Planets and Transits tabs plus the GRAHA AI dock. Owner-only (`kx_owner` cookie); `eph_` ids come from the in-memory store |
| `/chart/sample` | Public sample chart, computed on each request (key-free) |
| `/explore-3d` | **Stub.** "Coming soon" placeholder page linking back to `/` |
| `/privacy` | Privacy page (being added; contains placeholders to fill before launch) |
| `GET /api/transits?lagnaSign=1..12&date=` | Current or dated transits relative to a lagna sign (CDN-cached) |
| `POST /api/graha-ai` | Streams a Gemini answer grounded in a persisted chart; owner-checked, message capped at 2000 chars |
| `GET /api/graha-ai/check` | `{ available }`: whether `GEMINI_API_KEY` is set |
| `POST /api/graha-ai/feedback` | Stores a rating on the latest tutor reply (analytics only; never fed back into prompts) |

Chart creation is a server action (`app/actions/createChart.ts`), not an API route.

## Architecture notes

- **Engine is server-side only** (`lib/astro/computeChart.ts`, `lib/astro/transits.ts`). The client never loads `sweph`. Lahiri is the default ayanamsha (Raman and KP are supported by the engine), houses are whole-sign, Rahu uses the true node.
- **geo-tz data path:** Turbopack rewrites `__dirname`, which broke geo-tz's data lookup. `lib/geoTzEnv.ts` sets `GEO_TZ_DATA_PATH` before geo-tz loads; it must stay the first import of `computeChart.ts`. `instrumentation.ts` is intentionally a no-op.
- **Interpretations are composed at runtime** from `jyotish-knowledge-base.json` (`lib/kb.ts`, `lib/interpret.ts`). There is no canned combination lookup.
- **Supabase client is lazy** (`lib/supabase.ts`): with no keys, queries resolve to a `SUPABASE_NOT_CONFIGURED` error instead of throwing, so callers degrade without crashing. Queries are bounded by a 10s abort timeout.
- **Ownership is anonymous:** a random `kx_owner` httpOnly cookie (5 years) is set on first chart creation; charts and the AI tutor are only served to the matching cookie.
- **Rate limiting** (`lib/rateLimit.ts`): shared across instances via `public.rate_limit_hit` in Supabase. If Supabase is not configured or the call fails, it falls back to a per-instance in-memory limit. Keyed by owner cookie, then client IP.
  - GRAHA AI: 10 requests per minute
  - Chart creation: 5 per 10 minutes
- **Footer:** every page carries a site footer with an educational disclaimer (being added).

## Engine validation

```bash
npm test
```

`__tests__/engine.test.ts` uses a reference chart (1985-01-01 08:00, New Delhi, 28.6139 N 77.2090 E) and asserts:

- (a) the Lahiri ayanamsha is 22.5 to 25 degrees, and every sidereal longitude differs from tropical by 22.5 to 25 degrees (guards against shipping a tropical chart);
- (b) Lagna Sagittarius, Sun Sagittarius house 1, Moon Aries house 5 in Ashwini, Saturn Scorpio, Jupiter Sagittarius;
- it also prints the full D1 table to stdout for a manual spot-check against [AstroSage](https://www.astrosage.com/free/online-birth-chart.asp) with Lahiri selected.

Other suites: `computeChart.test.ts` (same reference chart through the real engine, timezone/UTC, dasha start, input rejection including an out-of-range ephemeris year), `dasha.test.ts` (antardasha boundaries), `createChart.validation.test.ts` (zod input schema), `createChart.ephemeral.test.ts` (key-free and persisted creation paths), `supabase-lazy.test.ts`, `feedback-route.test.ts` (no-key behaviour), `rateLimit.test.ts`, `formatDob.test.ts`.

## Launch checklist

- [ ] **Swiss Ephemeris licence (blocker).** `sweph` is AGPL / commercial dual-licensed. AGPL obligations apply to any public network deployment, paid or free, not just once the app is monetised. Before going public, pick one: publish the full source under AGPL, buy the Astrodienst commercial licence, or replace the engine. See `LICENSING.md`.
- [ ] **Fix `SUPABASE_SERVICE_KEY` in Vercel, then enable RLS.** On 6 Dec 2026 the production value was not the service-role key (inserts failed with RLS error 42501 and `rate_limit_hit` was denied). Replace it with the service_role / secret key, redeploy, then apply `supabase/migrations/20261206_enable_rls.sql`.
- [ ] **Fix `GEMINI_API_KEY` in Vercel.** On 6 Dec 2026 Google rejected the production value (401, ACCESS_TOKEN_TYPE_UNSUPPORTED): it is not a Gemini API key. Create one at aistudio.google.com/app/apikey.
- [ ] **Privacy page:** fill in every placeholder on `/privacy` before launch.
- [ ] **Vercel env vars:** `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GEMINI_API_KEY` set for Production and Preview.
- [ ] **Gemini model responds:** with the key set, send one GRAHA AI message on a saved chart and confirm a streamed answer (not a 404 / model-not-found). Change `GEMINI_MODEL` in `lib/gemini.ts` if Google has retired it.
- [ ] `supabase/migrations/*.sql` applied to the production project.

## Licensing

See [`LICENSING.md`](./LICENSING.md) for the Swiss Ephemeris options. Treat the licence choice as a launch blocker, as described in the checklist above.
