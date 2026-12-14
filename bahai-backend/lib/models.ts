// Which AI models "Ask BaHAI" uses, and how it reaches them.
//
// With ANTHROPIC_API_KEY set, questions go straight to Anthropic with that key (no Vercel AI Gateway).
// With OPENAI_API_KEY set, voice questions go straight to OpenAI with that key.
// Without a key, each falls back to Vercel AI Gateway, which signs in with the deployment's OIDC token.
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel, TranscriptionModel } from 'ai';

/** The text and photo model for POST /api/assistant. */
export function chatModel(): LanguageModel {
  const key = process.env.ANTHROPIC_API_KEY;
  if (key) return createAnthropic({ apiKey: key })(process.env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5');
  return process.env.AI_MODEL ?? 'anthropic/claude-haiku-5.5';
}

/** The speech-to-text model for POST /api/assistant/transcribe. */
export function transcriptionModel(): TranscriptionModel {
  const key = process.env.OPENAI_API_KEY;
  if (key) return createOpenAI({ apiKey: key }).transcription(process.env.OPENAI_TRANSCRIBE_MODEL ?? 'gpt-4o-mini-transcribe');
  return process.env.AI_TRANSCRIBE_MODEL ?? 'openai/gpt-4o-mini-transcribe';
}
