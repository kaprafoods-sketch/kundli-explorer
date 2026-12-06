import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { getGemini, GEMINI_MODEL, GEMINI_THINKING_LEVEL } from "@/lib/gemini";
import { supabase, abortSignalAfter, SUPABASE_QUERY_TIMEOUT_MS } from "@/lib/supabase";
import type { ChartRow } from "@/lib/types";
import { kb } from "@/lib/kb";
import {
  checkRateLimit,
  rateLimitKey,
  ipFromHeaders,
  GRAHA_AI_RATE_LIMIT,
  MAX_GRAHA_MESSAGE_CHARS,
} from "@/lib/rateLimit";
import {
  composePlanetInterpretation,
  composeHouseReading,
  composeLagnaReading,
} from "@/lib/interpret";
import {
  trackAnalyticsEvent,
  createTtftTimer,
  isFirstAiQuestion,
} from "@/lib/analytics";
import type { NatalChart } from "@/lib/astro/computeChart";
import type { GrahaId } from "@/lib/kb";

export const runtime = "nodejs";

// Safety rail, not a target: a short tutor answer should finish in under 15s.
// 60 is the most Vercel Hobby allows (1-60), and it stays valid if the project
// is on Fluid compute (300s ceiling). A request that still runs past 60s fails
// fast instead of hanging for minutes.
export const maxDuration = 60;

// ── System prompt ─────────────────────────────────────────────────────────────

function buildBaseInstruction(chart: NatalChart): string {
  const placements = chart.placements
    .filter((p) => p.body !== "lagna")
    .map((p) => {
      const g = kb.grahas[p.body as GrahaId];
      const r = kb.rashis[p.sign];
      return `- ${g?.sanskrit ?? p.body} (${g?.en ?? p.body}): House ${p.house}, ${r?.sanskrit ?? p.sign} (${r?.en ?? p.sign}), ${p.dignity}${p.retrograde ? ", retrograde" : ""}`;
    })
    .join("\n");

  return `You are GRAHA AI, a Jyotish (Vedic astrology) educator. Your role is to TEACH the user to understand their birth chart — not to make predictions.

CHART: ${chart.meta.name}, born ${chart.meta.dob} (${chart.meta.tz})
Ayanamsha: Lahiri (${chart.meta.ayanamshaValue?.toFixed(2) ?? "~23.65"}°) | House system: Whole-sign
Lagna (Ascendant): ${chart.ascendant.sign} (sign ${chart.lagnaSign})

PLACEMENTS:
${placements}

Dasha: Currently in ${chart.dasha.current.maha.lord} Mahadasha / ${chart.dasha.current.antar.lord} Antardasha
(${new Date(chart.dasha.current.maha.start).toDateString()} – ${new Date(chart.dasha.current.maha.end).toDateString()})

TEACHING RULES (non-negotiable):
1. Always TEACH the reasoning — cite the actual placement, sign, dignity, and house in every answer.
2. NEVER make fatalistic statements: "you will suffer", "bad luck", "danger", "loss", "failure". This is an educational tool for self-understanding.
3. Follow the Planet + House + Sign + Dignity + Aspects formula when interpreting.
4. Cite the dignity explicitly (exalted / own / friend / neutral / enemy / debilitated).
5. Use Sanskrit names alongside English on first mention: Shani/Saturn, Guru/Jupiter, Karka/Cancer.
6. Agency-focused language: "this placement gives you the capacity for…" — never "this will make you…".
7. If asked for predictions, explain what the dasha/placement MEANS and how to consciously work with its energy.

Be warm, grounded, and intellectually honest — this is astrology as a tool for self-understanding.`;
}

function buildFocusBlock(
  focus: { kind: "planet" | "house" | "lagna"; id?: string | number },
  chart: NatalChart
): string {
  try {
    if (focus.kind === "planet" && focus.id) {
      const grahaId = String(focus.id) as GrahaId;
      const placement = chart.placements.find((p) => p.body === grahaId);
      if (!placement) return "";
      const interp = composePlanetInterpretation(placement, chart.placements);
      const graha = kb.grahas[grahaId];
      return `
FOCUSED PLACEMENT (user is looking at this):
${graha?.sanskrit ?? grahaId} (${graha?.en ?? grahaId}) in House ${placement.house} — ${kb.rashis[placement.sign]?.sanskrit} (${kb.rashis[placement.sign]?.en}), ${interp.dignityLabel}
${interp.pillars.planet}
${interp.pillars.house}
${interp.pillars.sign}
${interp.pillars.dignity}
${interp.pillars.aspects ? interp.pillars.aspects : ""}

Center your answers on this placement unless the user explicitly asks about something else.`;
    }

    if (focus.kind === "house" && focus.id) {
      const houseNum = Number(focus.id);
      const reading = composeHouseReading(houseNum, chart.lagnaSign, chart.placements);
      return `
FOCUSED HOUSE (user is looking at this):
${reading.headline}
Sign: ${reading.sign.sanskrit} (${reading.sign.en}), ruled by ${reading.sign.ruler}
Signifies: ${reading.significations.slice(0, 6).join(", ")}
${reading.body}

Center your answers on this house unless the user explicitly asks about something else.`;
    }

    if (focus.kind === "lagna") {
      const reading = composeLagnaReading(chart.lagnaSign, chart.placements);
      return `
FOCUSED ON LAGNA (user is looking at the Ascendant):
${reading.headline}
${reading.body}
${reading.pillars.planet}

Center your answers on the Lagna/Ascendant unless the user explicitly asks about something else.`;
    }
  } catch {
    // composer errors must never 500 the request
  }
  return "";
}

// ── Route handler ─────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  // Analytics (Phase 0): TTFT is measured from request start to the first
  // streamed token (see the stream loop below). The timer is created here
  // so the DB work above the stream counts toward the wait the user feels.
  const requestStartedAtMs = Date.now();
  const ttft = createTtftTimer(requestStartedAtMs);

  const ai = getGemini();
  if (!ai) return new Response("GEMINI_API_KEY not configured", { status: 503 });

  let chartId: string;
  let message: string;
  let focus: { kind: "planet" | "house" | "lagna"; id?: string | number } | undefined;

  try {
    const body = await req.json();
    chartId = body.chartId;
    message = String(body.message ?? "");
    focus = body.focus;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  if (!chartId || !message.trim()) {
    return new Response("Missing chartId or message", { status: 400 });
  }

  // Server-side message cap (P5): trim before measuring, reject with 422.
  // A pasted 100k-char message is otherwise a large token bill per request.
  const trimmedMessage = message.trim();
  if (trimmedMessage.length > MAX_GRAHA_MESSAGE_CHARS) {
    return new Response("Message is too long. Please keep it under 2,000 characters.", {
      status: 422,
    });
  }

  // Rate limit (P5): per owner token, falling back to client IP, checked
  // before any DB read or Gemini call so abuse burns nothing.
  const cookieStore = await cookies();
  const rlIdentity = rateLimitKey(
    GRAHA_AI_RATE_LIMIT.prefix,
    cookieStore.get("kx_owner")?.value,
    ipFromHeaders(req.headers)
  );
  const rl = await checkRateLimit(rlIdentity, GRAHA_AI_RATE_LIMIT.limit, GRAHA_AI_RATE_LIMIT.windowMs);
  if (!rl.allowed) {
    return new Response("Too many requests. Please wait a moment and try again.", {
      status: 429,
      headers: { "Retry-After": String(rl.retryAfter) },
    });
  }

  // Bound the pre-stream DB round-trips (same M3 stall class as the chart
  // page): one shared abort budget for the chart lookup, history load and
  // user-message insert. A stall fails fast with 503 instead of hanging.
  const { signal, cancel } = abortSignalAfter(SUPABASE_QUERY_TIMEOUT_MS);
  let record: ChartRow | null = null;
  try {
    const res = await supabase
      .from("Chart")
      .select("*")
      .eq("id", chartId)
      .abortSignal(signal)
      .single();
    record = res.data as ChartRow | null;
  } catch (e) {
    cancel();
    if (e instanceof Error && e.name === "AbortError") {
      return new Response("Chart lookup timed out. Please try again.", { status: 503 });
    }
    return new Response("Chart not found", { status: 404 });
  }

  if (!record) {
    cancel();
    return new Response("Chart not found", { status: 404 });
  }

  // Owner check (P3): only the chart's owner may use the AI tutor on it.
  // A leaked /chart/<uuid> link must not expose birth details or burn this
  // chart's Gemini quota. Same 404 as a missing chart — no existence oracle.
  const ownerToken = cookieStore.get("kx_owner")?.value;
  if (record.ownerToken && record.ownerToken !== ownerToken) {
    cancel();
    return new Response("Chart not found", { status: 404 });
  }

  const chart = record.data as NatalChart;

  const systemInstruction =
    buildBaseInstruction(chart) +
    (focus ? buildFocusBlock(focus, chart) : "");

  // Load thread history — a failure here must not kill the reply.
  // `historyLoadedOk` is the once-per-chart guard for the first-question
  // event: a failed load must not look like "no earlier questions".
  let history: { role: string; content: string }[] = [];
  let historyLoadedOk = false;
  try {
    const res = await supabase
      .from("TutorMessage")
      .select("*")
      .eq("chartId", chartId)
      // Newest 30, then back to chronological order. (Ascending + limit
      // returned the FIRST 30 messages, so long chats lost recent context.)
      .order("createdAt", { ascending: false })
      .limit(30)
      .abortSignal(signal);
    if (res.error) {
      console.error("graha-ai history load failed:", res.error);
    } else {
      history = ((res.data ?? []) as { role: string; content: string }[]).reverse();
      historyLoadedOk = true;
    }
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      cancel();
      return new Response("Service temporarily unavailable. Please try again.", { status: 503 });
    }
    console.error("graha-ai history load failed:", e);
  }

  // Persist user message before streaming (uses the trimmed, capped text).
  try {
    const { error } = await supabase
      .from("TutorMessage")
      .insert({ chartId, role: "user", content: trimmedMessage })
      .abortSignal(signal);
    if (error) console.error("graha-ai persist user message failed:", error);
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      cancel();
      return new Response("Service temporarily unavailable. Please try again.", { status: 503 });
    }
    console.error("graha-ai persist user message failed:", e);
  }
  cancel();

  // Analytics (Phase 0): the question was received and the history load
  // above returned zero messages, so this is the chart's first Graha AI
  // question. Fires once per chart by construction: any earlier question
  // would appear in the history. Fired here, before streaming, so a
  // stream failure does not lose the count.
  if (isFirstAiQuestion(historyLoadedOk, history.length)) {
    trackAnalyticsEvent("chart_first_ai_question");
  }

  const contents = [
    ...((history ?? []).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content as string }],
    }))),
    { role: "user", parts: [{ text: trimmedMessage }] },
  ];

  const response = await ai.models.generateContentStream({
    model: GEMINI_MODEL,
    contents,
    config: {
      systemInstruction,
      maxOutputTokens: 1024,
      // LOW thinking: the prompt already carries the composed interpretation,
      // so the model answers from it instead of reasoning at length first.
      thinkingConfig: { thinkingLevel: GEMINI_THINKING_LEVEL },
    },
  });

  let fullReply = "";

  const readable = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of response) {
          const text = chunk.text;
          if (text) {
            // Analytics (Phase 0): time from request start to first
            // streamed token, reported as the raw millisecond value.
            // The timer returns a value only for the first chunk.
            const ms = ttft.markFirstToken();
            if (ms !== null) trackAnalyticsEvent("ai_first_token_ms", { ms });
            fullReply += text;
            controller.enqueue(new TextEncoder().encode(text));
          }
        }
      } finally {
        controller.close();
        if (fullReply) {
          await supabase
            .from("TutorMessage")
            .insert({ chartId, role: "assistant", content: fullReply })
            .then(({ error }) => {
              if (error) console.error("graha-ai persist:", error);
            });
        }
      }
    },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
