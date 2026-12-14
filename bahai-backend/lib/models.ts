import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { APICallError, wrapLanguageModel, type LanguageModel, type TranscriptionModel } from 'ai';

// Which AI answers Ask BaHAI, picked by the keys set in the environment.
// Text and photos: ANTHROPIC_API_KEY (Claude, with Gemini as backup when that key is set too), then
// HF_TOKEN (Hugging Face), then GOOGLE_GENERATIVE_AI_API_KEY (Gemini free tier: 3.5 Flash-Lite, then 3.8
// Flash, then OpenRouter's free Gemma 4 if OPENROUTER_API_KEY is set), then Vercel AI Gateway.
// Voice (Claude can't hear audio): HF_TOKEN, then Gemini (free tier), then OPENAI_API_KEY, then AI Gateway.
// AI Gateway needs a card on the Vercel team, even for its free credit.

// Hugging Face's router speaks the OpenAI API for chat (with photos) and for speech-to-text.
export const HF_ROUTER = 'https://router.huggingface.co/v1';
// Low-cost picks from the models the router serves (see .env.example to change them):
// Gemma 4 26B-A4B reads text and photos and writes Tagalog and English well, at about $0.04 / $0.15 per
// million tokens in / out; Qwen3-VL 30B-A3B is a photo-capable backup for when Gemma is busy;
// Whisper large-v3 turbo turns English, Tagalog and Taglish speech into text.
export const HF_DEFAULTS = {
  chat: 'google/gemma-4-26B-A4B-it',
  fallback: 'Qwen/Qwen3-VL-30B-A3B-Instruct',
  transcribe: 'openai/whisper-large-v3-turbo',
};

const huggingFace = (token: string) => createOpenAI({ apiKey: token, baseURL: HF_ROUTER, name: 'huggingface', fetch: loggedFetch });

export function chatModel(): LanguageModel {
  const anthropic = process.env.ANTHROPIC_API_KEY;
  if (anthropic) {
    const claude = createAnthropic({ apiKey: anthropic, fetch: loggedFetch })(process.env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5');
    // With a Gemini key too, Gemini answers when Claude is busy or the Anthropic account is out of credit.
    const google = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (!google) return claude;
    return withBackup(claude, createGoogleGenerativeAI({ apiKey: google, fetch: loggedFetch })(process.env.GOOGLE_MODEL ?? 'gemini-3.5-flash-lite'));
  }
  const hf = process.env.HF_TOKEN;
  if (hf) {
    const router = huggingFace(hf);
    return withBackup(router.chat(process.env.HF_MODEL ?? HF_DEFAULTS.chat), router.chat(process.env.HF_FALLBACK_MODEL ?? HF_DEFAULTS.fallback));
  }
  const google = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (google) {
    const gemini = createGoogleGenerativeAI({ apiKey: google, fetch: loggedFetch });
    // Flash-Lite first: its free quota is larger and it was more reliable than 3.8 Flash, whose free tier
    // often answered 503 or hung. Each one that is busy, out of quota or silent hands over to the next.
    // A free OpenRouter key adds Gemma 4 (free, reads photos) for when both Gemini models are out.
    return withBackup(gemini(process.env.GOOGLE_MODEL ?? 'gemini-3.5-flash-lite'), gemini(process.env.GOOGLE_FALLBACK_MODEL ?? 'gemini-3.8-flash'), ...openRouterFree());
  }
  const free = openRouterFree();
  if (free.length) return free[0];
  return process.env.AI_MODEL ?? 'anthropic/claude-haiku-5.5';
}

export const OPENROUTER_FREE_MODEL = 'google/gemma-4-31b-it:free';

/** OpenRouter's free Gemma 4 (50 free questions a day per account; 1,000 after a one-time $10 top-up). */
function openRouterFree(): ProviderModel[] {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return [];
  return [createOpenAI({ apiKey: key, baseURL: 'https://openrouter.ai/api/v1', name: 'openrouter', fetch: loggedFetch })
    .chat(process.env.OPENROUTER_MODEL ?? OPENROUTER_FREE_MODEL)];
}

type ProviderModel = Extract<Parameters<typeof wrapLanguageModel>[0]['model'], { specificationVersion: 'v4' }>;

/** How long a model may take to start answering before the next model in line is asked. */
export const START_WAIT_MS = Number(process.env.AI_START_WAIT_MS ?? 10_000);

/** Asks the next model in line when one is overloaded, out of quota or credit, or briefly down. */
function withBackup(main: ProviderModel, ...backups: ProviderModel[]): LanguageModel {
  if (!backups.length) return main;
  const backup = withBackup(backups[0], ...backups.slice(1)) as ProviderModel;
  return wrapLanguageModel({
    model: main,
    middleware: {
      specificationVersion: 'v4',
      wrapStream: async ({ params }) => {
        // Free models sometimes hang without answering or erroring. Give each one a short time to start,
        // then stop it and ask the next one, so the boarder isn't left waiting for the overall time limit.
        const stop = new AbortController();
        const outer = params.abortSignal;
        const onOuter = () => stop.abort(outer?.reason);
        if (outer?.aborted) onOuter(); else outer?.addEventListener('abort', onOuter, { once: true });
        let slow = false;
        const timer = setTimeout(() => { slow = true; stop.abort(new Error('no answer in time')); }, START_WAIT_MS);
        try {
          return await main.doStream({ ...params, abortSignal: stop.signal });
        } catch (e) {
          if (outer?.aborted) throw e;
          if (!slow && !isBusy(e)) throw e;
          const why = slow ? `gave no answer in ${START_WAIT_MS / 1000} s` : `is busy (${(e as APICallError).statusCode})`;
          console.error(`${main.modelId} ${why}, asking ${backup.modelId} instead`);
          return backup.doStream(params);
        } finally {
          clearTimeout(timer);
          outer?.removeEventListener('abort', onOuter);
        }
      },
    },
  });
}

export function transcriptionModel(): TranscriptionModel {
  const hf = process.env.HF_TOKEN;
  if (hf) return huggingFace(hf).transcription(process.env.HF_TRANSCRIBE_MODEL ?? HF_DEFAULTS.transcribe);
  const google = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (google) return createGoogleGenerativeAI({ apiKey: google, fetch: loggedFetch }).transcription(process.env.GOOGLE_TRANSCRIBE_MODEL ?? 'gemini-3.5-transcribe');
  const openai = process.env.OPENAI_API_KEY;
  if (openai) return createOpenAI({ apiKey: openai }).transcription(process.env.OPENAI_TRANSCRIBE_MODEL ?? 'gpt-4o-mini-transcribe');
  return process.env.AI_TRANSCRIBE_MODEL ?? 'openai/gpt-4o-mini-transcribe';
}

/**
 * Fetch for the AI provider that logs slow or refused calls: the HTTP status, how long the provider took,
 * and its Retry-After header, so a rate limit shows up in Vercel's logs instead of a silent wait.
 */
const loggedFetch: typeof fetch = async (input, init) => {
  const started = Date.now();
  try {
    const res = await fetch(input, init);
    const ms = Date.now() - started;
    if (!res.ok || ms > 10_000) {
      const wait = res.headers.get('retry-after');
      let detail = '';
      if (!res.ok) detail = (await res.clone().text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
      console.error(`AI provider answered ${res.status} after ${ms} ms${wait ? `, retry-after ${wait}` : ''}${detail ? `: ${detail}` : ''}`);
    }
    return res;
  } catch (e) {
    console.error(`AI provider call failed after ${Date.now() - started} ms: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
};

/** True when the AI provider said it is overloaded, out of quota or credit, or briefly down, so another model may still answer. */
export function isBusy(e: unknown): boolean {
  if (!APICallError.isInstance(e)) return false;
  const status = e.statusCode ?? 0;
  // 402: the provider account is out of credit, so another provider may still answer.
  return status === 402 || status === 429 || status >= 500;
}

