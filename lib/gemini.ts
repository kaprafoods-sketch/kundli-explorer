import { GoogleGenAI, ThinkingLevel } from "@google/genai";

// ← one-line swap point (2.5-flash was retired for new API users; Google directs to 3.8-flash)
export const GEMINI_MODEL = "gemini-3.8-flash";

// Thinking level for the tutor. Gemini 3 models think before the first token,
// and the route sent no thinking config, so the model used its default
// (MEDIUM on 3.8-flash). That silent thinking phase is what made one-sentence
// answers take 1-2 minutes to start. LOW is the fastest level 3.8-flash
// accepts: thinking cannot be turned off on Gemini 3, and MINIMAL is rejected
// on this model. LOW fits because the prompt already carries the composed
// interpretation, so the model verbalises pre-computed reasoning instead of
// deriving it. Do not set thinkingBudget here: Gemini 3 ignores it, and
// setting both level and budget in one request returns an error.
export const GEMINI_THINKING_LEVEL = ThinkingLevel.LOW;

export function getGemini(): GoogleGenAI | null {
  if (!process.env.GEMINI_API_KEY?.trim()) return null;
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

export function hasGeminiKey(): boolean {
  return !!process.env.GEMINI_API_KEY?.trim();
}
