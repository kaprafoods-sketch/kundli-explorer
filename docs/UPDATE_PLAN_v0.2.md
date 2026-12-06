# GRAHA update plan (v0.2 and v0.3)

Written 6 Dec 2026. Input: the MyNaksh product audit of the same date, plus the current state of this repo and the live site.

## 1. What the audit is and is not

- **Fact (observed in one session):** MyNaksh's screens, prices, feature gates and the bugs listed in the audit.
- **Inference:** that pay per minute chat is their main revenue line, and that "Coming soon" tools exist in their native app. Neither is verified.
- **Not evidence of demand:** the audit shows what a competitor built, not what users value or pay for. We have no usage data of our own either. The database held 17 charts and 24 chat messages before today, almost certainly our own testing, and the app has no analytics.

So the plan below treats the audit as a map of table stakes and of openings, not as a spec to copy.

## 2. Positioning (recommendation)

Do not build a cheaper MyNaksh. Their model depends on fear hooks, permanent fake discounts, an "Ask free" that is one free minute, and ambiguity about whether astrologers are AI or human. The audit itself flags these as trust and regulatory risks, and they contradict what GRAHA already says on its home page: education, not fortune telling.

Recommended position: **the honest kundli. Everything computed is shown, explained and free to explore, and the AI is clearly an AI.**

Openings the audit exposes, where we are already ahead or can get ahead cheaply:

| Area | MyNaksh (per audit) | GRAHA today | Move |
|---|---|---|---|
| Birth place | India only | Global search | Keep. Say it on the home page (NRIs). |
| Planet data | No degrees, pada or dignity. Retrograde bug | Engine computes degrees, nakshatra, pada, dignity | Show all of it, one source of truth |
| House readings | 1 of 12 free, rest behind the app | Composed at runtime from the knowledge base | All 12 free in a Houses tab |
| Divisional charts | D1, D9, D10 (D9 and D10 reuse D1 text) | D1 only | Add D9 and D10 with their own text |
| Chart style | North and South | North only | Add South |
| Dasha | Current chain only | Current maha and antar | Full expandable timeline |
| Doshas | Four flags, no explanation | None | Add, with the rule and the reasoning shown |
| Matching | "Coming soon" | Multi profile already exists | Build Ashtakoot matching |
| Panchang | Delhi and today only | None | Any place, any date |
| AI | Paid per minute, AI or human unclear | Free, labelled as AI, but 60 to 70 s per reply | Fix speed first |
| Profiles | One, with an edit cap | Several, with relation labels | Keep. Needed for matching |
| Languages | 7 to 9 | English | Hindi and Hinglish AI replies first |
| Accounts | Phone login | Cookie only (charts lost if the cookie is cleared) | Optional sign in, v0.3 |

## 3. Phases

Sizes are relative (S, M, L), not day estimates.

### Phase 0. Launch blockers (S). Do first, nothing else ships before it.

1. **AI reply speed.** Live replies took 58 to 70 seconds for one sentence on 6 Dec 2026. Target: first words on screen in under 3 seconds, full short answer in under 15. Likely cause (not yet confirmed): model thinking time before the first token. Measure first, then set the thinking budget or change `GEMINI_MODEL`. Also set `maxDuration` on the route.
2. **Swiss Ephemeris licence.** Decide: publish the source under AGPL, buy the Astrodienst licence, or swap the engine. Applies to any public deployment, paid or free. Owner: Reshav.
3. **Privacy page placeholders** in `app/privacy/contact.ts`. Owner: Reshav.
4. **Basic measurement.** Privacy light analytics for four numbers: onboarding completion, share of charts that ask at least one AI question, time to first AI token, 7 day return. Update the privacy page when a provider is added.
5. **Vercel hygiene.** Tick Preview on the three live keys so branches can be tested. Delete the four unused variables. Confirm the Gemini key is on a paid tier (free tier prompts can be used by Google, and ours contain names and birth details).

Done when: a new user gets a chart and an AI answer in under 15 seconds on production, and items 2 and 3 are closed.

### Phase 1. Kundli depth (L). The core of v0.2.

1. **Planets table:** degree in sign, nakshatra and pada, dignity, house, retrograde. The chart graphic and the table must read the same field, with a test that fails if they disagree (this is MyNaksh's visible bug). Rahu and Ketu: state the node convention used.
2. **D9 Navamsa and D10 Dashamsa**, computed from longitudes, with their own house panels and text. No reuse of D1 text.
3. **South Indian chart style** toggle, remembered per user.
4. **Houses tab:** all 12 houses, full readings, strengths and watch outs, composed from the knowledge base.
5. **Dasha timeline:** all nine mahadashas for the life span, expandable to antar and pratyantar, current period highlighted.
6. **Doshas tab:** Mangal, Kaal Sarp, Sade Sati, Pitra. Each shows present or absent, the exact rule used, the placements that triggered it, known cancellation conditions, and where traditions disagree. No fear language.

Done when: every new calculation matches an independent reference (for example Jagannatha Hora or AstroSage with Lahiri) on at least three reference charts, encoded as tests.

### Phase 2. Kundli matching (M). Completes v0.2.

1. **Ashtakoot (36 guna) matching** between any two saved profiles, or one saved and one entered on the spot. Show each of the eight kootas with its score and what it measures.
2. **Mangal dosha comparison** for the pair.
3. Educational framing: what the score does and does not say. No verdicts on whether to marry.

Done when: scores match a reference for three known pairs.

### Phase 3. Daily return loop (L). v0.3.

1. **Panchang** for any place and date: tithi, nakshatra, yoga, karana, vara with end times, sunrise and sunset, Rahu Kalam, Yamagandam, Gulika, Abhijit, Chaughadiya. Validate against Drik Panchang for three cities.
2. **Today for you:** today's transits over the natal chart, in plain language, built on the existing Transits tab.
3. **Timeline:** past, now and next, anchored on dasha periods. Themes to notice, never dated events.
4. **Rashi pages by Moon sign** (sidereal), for search traffic. No tropical date ranges, no outer planets.

### Phase 4. Accounts and languages (M). v0.3.

1. **Optional sign in** (Supabase Auth, Google or email link) so charts follow the user across devices. Existing cookie charts attach to the account on first sign in.
2. **Hindi and Hinglish AI replies** via a language preference. Full interface translation later.

### Phase 5. Monetisation test (decision first, build later)

Only after Phase 0 item 2 is closed and there is retention data. Hypothesis to test: a free daily allowance of AI questions plus paid credit packs, or one time deep reports at honest fixed prices. Needs Razorpay, GST handling, terms and a refund policy.

## 4. What we will not copy

- Fear hooks such as "Mercury is weak, affecting your marriage".
- Permanent struck through prices.
- "Ask free" that leads to a paywall.
- AI personas presented as verified human astrologers.
- Cutting readings short to push an app install.
- A store of bracelets and rudraksha.
- Dated predictions of life events.

## 5. Decisions needed from Reshav

1. Positioning: honest and educational (recommended) or a predictions marketplace.
2. Licence path for Swiss Ephemeris.
3. Whether dated "likely events" are ever allowed. Recommendation: no.
4. Sign in method for v0.3: Google, email link or phone OTP.
5. Monetisation hypothesis for Phase 5.
6. v0.2 scope: Phases 0, 1 and 2 (recommended), or pull Panchang forward and push matching back.

## 6. How we will know it worked

- Onboarding completion rate.
- Share of new charts that ask at least one AI question.
- Median time to first AI token.
- 7 day return rate.
- Five to ten observed user sessions in the private beta, before any public launch.

## 7. Risks

- **Accuracy.** Each new calculation is a new way to be wrong in public. Mitigation: reference tests before any UI.
- **Scope.** Phases 1 to 4 are large. Mitigation: one phase per pull request, each shippable alone.
- **Tradition differences.** Dosha and matching rules vary. Mitigation: state the rule used on screen.
- **Bundling on Vercel.** `sweph` and `geo-tz` broke production on 6 Dec 2026 when their loading changed. Mitigation: verify every phase on a Vercel preview, not only locally.
- **AI cost.** Free AI with real traffic costs money. Mitigation: the shared rate limiter is live; add a daily per user cap before a public launch.

## 8. Master prompt

Paste this into a new Claude Code session on this repo.

```
You are working on GRAHA (repo: kundli-explorer), a Next.js 16 App Router app for
learning Vedic astrology through your own birth chart. Stack: TypeScript, Tailwind 4,
Swiss Ephemeris (sweph, Lahiri, whole sign houses), Supabase (service role, server
side only), Gemini for the "Graha AI" tutor, deployed on Vercel. Positioning: the
honest kundli. Everything computed is shown and explained, the AI is clearly an AI,
and nothing is a prediction.

READ FIRST, before writing code
- AGENTS.md, README.md, BRAND.md, LICENSING.md, docs/UPDATE_PLAN_v0.2.md if present.
- The relevant guide in node_modules/next/dist/docs/ before touching any Next.js API.
  This Next.js version differs from what you remember.
- lib/astro/computeChart.ts, lib/interpret.ts, lib/kb.ts, jyotish-knowledge-base.json,
  components/chart/*, app/api/graha-ai/route.ts.

HARD RULES
1. Accuracy before UI. For every new calculation, first write tests with at least
   three reference charts whose expected values come from an independent source
   (Jagannatha Hora, AstroSage with Lahiri, or Drik Panchang). Tell me which source
   you used. If you cannot verify a value, say so. Never invent expected values.
2. One source of truth. A chart graphic and a table showing the same fact must read
   the same field. Add a test that fails if they can disagree.
3. Tone. Educational and agency focused. No fear language, no fatalistic statements,
   no dated predictions of events, no verdicts such as "do not marry". Where
   traditions disagree, say so and state the rule used.
4. No dark patterns: no fake discounts, no bait labelled free, no AI presented as a
   human, no content cut short to push an install.
5. Do not change how sweph or geo-tz are loaded (literal require("sweph"), both in
   serverExternalPackages and outputFileTracingIncludes). That broke production once.
6. Supabase: server side only, service role key, RLS stays on with no policies.
   Schema changes go in supabase/migrations/*.sql. Show me the SQL before applying
   it to the live project.
7. Secrets never go in code, commits, logs or chat. Ask me to set them in Vercel.
8. User facing copy: plain short sentences, no em dashes or en dashes.
9. Every phase must pass: npm test, npx tsc --noEmit, npm run lint, npm run build,
   and a check of the changed pages on the Vercel preview deployment at 390 px and
   1280 px wide. Local checks alone are not enough.
10. Work on a branch, one pull request per phase. Never push to main and never merge
    without my explicit go ahead.

PHASES, in this order. Stop after each one, report, and wait for my approval.

Phase 0. Launch blockers
- Graha AI is slow: 58 to 70 seconds for a one sentence answer in production.
  Measure where the time goes (time to first token vs total) before changing
  anything. Then fix it: thinking budget, model choice in lib/gemini.ts, or
  streaming behaviour. Target: first words under 3 seconds, a short answer under
  15. Add maxDuration to the route. Report before and after numbers.
- Add privacy light analytics for: onboarding completion, charts that ask at least
  one AI question, time to first AI token, 7 day return. Update app/privacy/page.tsx
  to disclose the provider.
- List what only I can do (licence decision, privacy placeholders, Vercel variables)
  and do not block on it.

Phase 1. Kundli depth
- Planets table: degree in sign, nakshatra, pada, dignity, house, retrograde.
- D9 Navamsa and D10 Dashamsa with their own house panels and text.
- South Indian chart style toggle, remembered per user.
- Houses tab: full readings for all 12 houses, composed from the knowledge base.
- Vimshottari timeline: all mahadashas, expandable to antar and pratyantar,
  current period highlighted.
- Doshas tab: Mangal, Kaal Sarp, Sade Sati, Pitra. Show present or absent, the
  exact rule, the placements that triggered it, cancellation conditions, and where
  traditions disagree.
- Extend jyotish-knowledge-base.json where content is missing. Readings are
  composed at runtime, not hard coded per combination.

Phase 2. Kundli matching
- Ashtakoot (36 guna) matching between two saved profiles, or one saved and one
  entered on the spot. Show all eight kootas with score and meaning.
- Mangal dosha comparison for the pair.
- Explain what the score does and does not tell you.

Phase 3. Daily return loop
- Panchang for any place and date: tithi, nakshatra, yoga, karana, vara with end
  times, sunrise, sunset, Rahu Kalam, Yamagandam, Gulika, Abhijit, Chaughadiya.
- "Today for you": today's transits over the natal chart, in plain language.
- Timeline: past, now, next, anchored on dasha periods. Themes, never dated events.
- Rashi pages by sidereal Moon sign for search. No tropical date ranges, no outer
  planets.

Phase 4. Accounts and languages
- Optional sign in with Supabase Auth so charts follow the user across devices.
  Attach existing cookie owned charts on first sign in. Ask me which method.
- Hindi and Hinglish replies from Graha AI via a language preference.

Out of scope unless I say so: payments, a store, paid reports, human astrologers,
a native app.

HOW TO WORK
- Start by reading the files above, then give me a short plan for Phase 0 only:
  what you will change, what you will measure, and any question whose answer
  changes the work. Then begin.
- Prefer small, reviewable commits. Keep existing tests passing.
- When something in production or in a dependency behaves differently from what
  you expected, stop and tell me what you saw before working around it.
- At the end of each phase report: what shipped, how it was verified (with the
  reference sources and numbers), what is not verified, and what you need from me.
- If you think the plan is wrong, say so and explain why before building.
```
