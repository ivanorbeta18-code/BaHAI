import { NextRequest, NextResponse } from 'next/server';
import { transcribe } from 'ai';
import { boarderFor, cors, fail, releaseQuestion } from '@/lib/http';
import { transcriptionModel } from '@/lib/models';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Speech-to-text (see lib/models.ts); handles English, Tagalog and Taglish.
const MAX_B64 = 3_000_000;          // about 2 MB of audio: a couple of minutes of speech
const TYPES = ['audio/m4a', 'audio/x-m4a', 'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/wav', 'audio/webm', 'audio/ogg'];

export function OPTIONS() { return new NextResponse(null, { status: 204, headers: cors }); }

// Turns a voice question into text. The app shows the text so the boarder can fix it before sending.
// The audio is not stored anywhere.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { audio?: unknown; mediaType?: unknown } | null;
  const type = typeof body?.mediaType === 'string' ? body.mediaType.split(';')[0].trim() : '';
  if (typeof body?.audio !== 'string' || !TYPES.includes(type)) return fail('bad_audio', 400);
  const audio = body.audio.replace(/^data:[^,]*,/, '');
  if (audio.length > MAX_B64) return fail('audio_too_large', 413);
  if (!/^[A-Za-z0-9+/=\s]+$/.test(audio)) return fail('bad_audio', 400);

  const who = await boarderFor(req);
  if (who instanceof NextResponse) return who;

  try {
    const r = await transcribe({ model: transcriptionModel(), audio: Buffer.from(audio, 'base64'), abortSignal: req.signal });
    return NextResponse.json({ text: r.text.trim().slice(0, 1000) }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('transcribe error', e instanceof Error ? e.message : e);
    if (!req.signal.aborted) await releaseQuestion(who.user.id);
    return fail('transcribe_failed', 502);
  }
}
