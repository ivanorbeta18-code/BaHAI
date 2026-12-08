// Network calls for "Ask BaHAI". The backend checks the sign-in, the boarder role and the daily limit;
// the app sends only the question, recent turns, an optional photo and the language.
import { fetch as expoFetch } from 'expo/fetch';
import { supabase } from './supabase';
import { readTextStream } from './assistant';

const base = () => process.env.EXPO_PUBLIC_API_URL;

async function token(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export class AskError extends Error {}

/** Asks the assistant and streams the answer into onText. Throws AskError(code) on failure. */
export async function askBahai(
  req: { question: string; history: { role: string; text: string }[]; image: { data: string; mediaType: string } | null; lang: 'en' | 'tl' },
  onText: (all: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const tk = await token();
  if (!base() || !tk) throw new AskError('unauthorized');
  let res: Response;
  try {
    res = await expoFetch(`${base()}/api/assistant`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
      body: JSON.stringify(req),
    }) as unknown as Response;
  } catch { throw new AskError('network'); }
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new AskError(typeof j?.error === 'string' ? j.error : 'server_error');
  }
  const all = res.body ? await readTextStream(res.body, onText) : await res.text();
  if (!/\S/.test(all)) throw new AskError('empty');
  onText(all);
  return all;
}

/** Sends a recording and returns the words, for the boarder to check before asking. */
export async function transcribeVoice(audio: string, mediaType: string): Promise<string> {
  const tk = await token();
  if (!base() || !tk) throw new AskError('unauthorized');
  let res: Response;
  try {
    res = await fetch(`${base()}/api/assistant/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` },
      body: JSON.stringify({ audio, mediaType }),
    });
  } catch { throw new AskError('network'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new AskError(typeof j?.error === 'string' ? j.error : 'transcribe_failed');
  return typeof j.text === 'string' ? j.text : '';
}

/** Reads a local file (photo or recording uri, or a web blob: URL) as base64 plus its type. */
export async function fileToBase64(uri: string, fallbackType: string): Promise<{ data: string; mediaType: string }> {
  const blob = await (await fetch(uri)).blob();
  const dataUrl: string = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  const comma = dataUrl.indexOf(',');
  const type = (blob.type || fallbackType).split(';')[0];
  return { data: dataUrl.slice(comma + 1), mediaType: type || fallbackType };
}
