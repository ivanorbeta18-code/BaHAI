// "Ask BaHAI" (Feature 003): pure helpers, unit-tested in assistant.test.ts.
// Network calls are in assistant-api.ts so these can run under plain Node.

export const MAX_QUESTION = 1000;

export type Turn = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  state: 'done' | 'streaming' | 'error';
  image?: string; // local photo uri, shown in the bubble only
};

export const canAsk = (text: string, busy: boolean) =>
  !busy && /\S/.test(text) && text.trim().length <= MAX_QUESTION;

/** What the server gets as earlier conversation: finished turns only, newest 10, text only. */
export const historyFor = (turns: Turn[]) =>
  turns.filter(x => x.state === 'done' && /\S/.test(x.text))
    .slice(-10)
    .map(({ role, text }) => ({ role, text }));

type T = (key: string, en: string) => string;

/** Plain-language message for an error code from the backend (or a network failure). */
export function errorMessage(code: string, t: T): string {
  switch (code) {
    case 'out_of_scope': return t('ai.offTopic', 'Sorry, I can only answer questions about your boarding house, like rent, bills, receipts and house rules.');
    case 'daily_limit': return t('ai.limit', 'You have used all your questions for today. Try again tomorrow.');
    case 'unauthorized': return t('ai.signin', 'Please log in again, then ask once more.');
    case 'boarders_only': return t('ai.boardersOnly', 'Ask BaHAI is for boarders.');
    case 'image_too_large': return t('ai.photoBig', 'That photo is too large. Try another photo.');
    case 'bad_image': return t('ai.photoType', 'Use a JPG or PNG photo.');
    case 'too_long': return t('ai.tooLong', 'Please make the question shorter.');
    case 'audio_too_large': return t('ai.voiceLong', 'The recording is too long. Keep it under a minute and a half.');
    case 'transcribe_failed': case 'bad_audio': return t('ai.voiceFail', 'Could not understand the recording. Try again or type it.');
    case 'network': return t('ai.offline', 'Could not reach BaHAI. Check your connection and try again.');
    default: return t('ai.fail', 'BaHAI could not answer right now. Please try again in a few minutes.');
  }
}

/** Shows an answer as plain text: drops Markdown marks (**bold**, # headings) that the app cannot draw. */
export function plainText(s: string): string {
  return s
    .replace(/\*\*([^*]+?)\*\*/g, '$1')
    .replace(/__([^_]+?)__/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/^#{1,6}[ \t]+/gm, '')
    .replace(/^([ \t]*)[*-][ \t]+/gm, '$1• ');
}

/** Reads a streamed UTF-8 text body, calling onText with the whole answer so far after each chunk. */
export async function readTextStream(body: ReadableStream<Uint8Array>, onText: (all: string) => void): Promise<string> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let all = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    all += dec.decode(value, { stream: true });
    onText(all);
  }
  all += dec.decode();
  onText(all);
  return all;
}
