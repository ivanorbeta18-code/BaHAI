import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel, TranscriptionModel } from 'ai';

// Which AI answers Ask BaHAI, picked by the keys set in the environment:
// 1. GOOGLE_GENERATIVE_AI_API_KEY: Gemini, straight from Google (free tier available).
// 2. ANTHROPIC_API_KEY / OPENAI_API_KEY: Claude and OpenAI, straight from each company.
// 3. No key: Vercel AI Gateway (needs a card on the Vercel team, even for its free credit).

export function chatModel(): LanguageModel {
  const google = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (google) return createGoogleGenerativeAI({ apiKey: google })(process.env.GOOGLE_MODEL ?? 'gemini-3.8-flash');
  const anthropic = process.env.ANTHROPIC_API_KEY;
  if (anthropic) return createAnthropic({ apiKey: anthropic })(process.env.ANTHROPIC_MODEL ?? 'claude-haiku-5-5');
  return process.env.AI_MODEL ?? 'anthropic/claude-haiku-5.5';
}

export function transcriptionModel(): TranscriptionModel {
  const google = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (google) return createGoogleGenerativeAI({ apiKey: google }).transcription(process.env.GOOGLE_TRANSCRIBE_MODEL ?? 'gemini-3.5-transcribe');
  const openai = process.env.OPENAI_API_KEY;
  if (openai) return createOpenAI({ apiKey: openai }).transcription(process.env.OPENAI_TRANSCRIBE_MODEL ?? 'gpt-4o-mini-transcribe');
  return process.env.AI_TRANSCRIBE_MODEL ?? 'openai/gpt-4o-mini-transcribe';
}
