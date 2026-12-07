// ── The connection to the language model (Google Gemini) ─────────────────────
// One function: send the conversation, get the answer back as it is being written.
// The words are passed on the moment they arrive, so the customer starts reading in
// about a second instead of waiting for the whole answer.
//
// Speed: Lucy answers short shop questions, so the model is asked to think as little as
// it supports. Each Gemini generation spells that setting differently; the first request
// finds the spelling the configured model accepts and it is remembered from then on.

const MODEL = process.env.GEMINI_CHAT_MODEL || process.env.GEMINI_MODEL || "gemini-flash-latest";
const API_BASE = (process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
const ENDPOINT = `${API_BASE}/v1beta/models/${MODEL}:streamGenerateContent?alt=sse`;

// Tried in this order until the model accepts one (the last one means "the model's default").
const THINKING_OPTIONS: (Record<string, unknown> | null)[] = [
  { thinkingLevel: "minimal" },
  { thinkingLevel: "low" },
  { thinkingBudget: 0 },
  null,
];
let thinkingChoice = Math.max(0, Math.min(THINKING_OPTIONS.length - 1, Number(process.env.GEMINI_CHAT_THINKING_STEP) || 0));
// Set once a request has gone through with the current choice: from then on it is known to work.
let thinkingProven = false;

// When Google refuses for lack of credit or too many requests, the AI is paused so customers'
// messages stop calling (and paying for) the API; the keyword replies answer meanwhile.
let pausedUntil = 0;
export const aiPaused = (): boolean => Date.now() < pausedUntil;
export const aiConfigured = (): boolean => !!process.env.GEMINI_API_KEY && process.env.CHATBOT_AI !== "off";

export interface ModelCall { name: string; args: Record<string, unknown>; id?: string }
export interface ModelTurn {
  /** The model's turn exactly as it has to be sent back when tools were called. */
  parts: any[];
  text: string;
  calls: ModelCall[];
}

class ModelError extends Error {
  constructor(message: string, public status: number, public body: string) {
    super(message);
  }
}

async function requestOnce(body: Record<string, any>, key: string, onText: (delta: string) => void, signal: AbortSignal): Promise<ModelTurn> {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const text = (await res.text().catch(() => "")).slice(0, 600);
    throw new ModelError(`Gemini ${res.status}: ${text.slice(0, 200)}`, res.status, text);
  }

  const parts: any[] = [];
  const calls: ModelCall[] = [];
  let text = "";
  const take = (payload: string) => {
    if (!payload || payload === "[DONE]") return;
    let data: any;
    try {
      data = JSON.parse(payload);
    } catch {
      return;
    }
    const got: any[] = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(got)) return;
    for (const part of got) {
      if (!part || typeof part !== "object") continue;
      if (part.functionCall?.name) {
        calls.push({
          name: String(part.functionCall.name),
          args: part.functionCall.args && typeof part.functionCall.args === "object" ? part.functionCall.args : {},
          id: typeof part.functionCall.id === "string" ? part.functionCall.id : undefined,
        });
        parts.push(part);
        continue;
      }
      if (typeof part.text === "string" && !part.thought) {
        text += part.text;
        if (part.text) onText(part.text);
      }
      // Neighbouring plain pieces of text are joined; anything signed stays exactly as it came.
      const last = parts[parts.length - 1];
      const plain = (p: any) => p && typeof p.text === "string" && !p.thought && !p.thoughtSignature && !p.functionCall;
      if (plain(part) && plain(last)) last.text += part.text;
      else parts.push(part);
    }
  };

  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    let cut: number;
    while ((cut = buffer.search(/\r?\n/)) >= 0) {
      const line = buffer.slice(0, cut);
      buffer = buffer.slice(cut + (buffer[cut] === "\r" ? 2 : 1));
      if (line.startsWith("data:")) take(line.slice(5).trim());
    }
  }
  if (buffer.startsWith("data:")) take(buffer.slice(5).trim());
  return { parts, text, calls };
}

/**
 * One turn of the model. `onText` receives the answer piece by piece while it is written.
 * Throws when the model cannot answer; the caller then uses the keyword replies.
 */
export async function modelTurn(body: Record<string, any>, onText: (delta: string) => void, timeoutMs = 25_000): Promise<ModelTurn> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  for (;;) {
    const thinking = THINKING_OPTIONS[thinkingChoice];
    const generationConfig = { ...(body.generationConfig || {}), ...(thinking ? { thinkingConfig: thinking } : {}) };
    let wrote = false;
    try {
      const turn = await requestOnce({ ...body, generationConfig }, key, (delta) => { wrote = true; onText(delta); }, AbortSignal.timeout(timeoutMs));
      thinkingProven = true;
      return turn;
    } catch (err: any) {
      const status = Number(err?.status) || 0;
      const text = String(err?.body || "");
      if (status === 402 || /prepayment credits|credits are depleted|enable billing|billing account/i.test(text)) pausedUntil = Date.now() + 15 * 60_000;
      else if (status === 429) pausedUntil = Date.now() + 60_000;
      // A 400 about thinking (or any 400 before this setting ever worked, as long as it is not
      // about the key) means this model does not know this spelling: move on to the next one
      // and ask again. Nothing has been written to the customer yet.
      const aboutThinking = /think|thought|budget/i.test(text);
      const canStep = status === 400 && !wrote && thinking !== null && !/api[ _-]?key/i.test(text) && (aboutThinking || !thinkingProven);
      if (!canStep) throw err;
      thinkingChoice++;
      thinkingProven = false;
    }
  }
}

/** For tests. */
export function resetModelState(): void {
  thinkingChoice = 0;
  thinkingProven = false;
  pausedUntil = 0;
}
