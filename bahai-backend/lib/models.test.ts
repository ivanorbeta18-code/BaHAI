import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APICallError, streamText, transcribe } from 'ai';
import { chatModel, isBusy, START_WAIT_MS, transcriptionModel } from './models.ts';

const apiError = (statusCode: number) =>
  new APICallError({ message: 'x', url: 'https://example.test', requestBodyValues: {}, statusCode, isRetryable: true });

test('isBusy: overloaded, out of quota and server errors let another model try', () => {
  assert.equal(isBusy(apiError(503)), true);
  assert.equal(isBusy(apiError(429)), true);
  assert.equal(isBusy(apiError(402)), true);
  assert.equal(isBusy(apiError(500)), true);
});
test('isBusy: a bad key or bad request is not passed to the backup model', () => {
  assert.equal(isBusy(apiError(400)), false);
  assert.equal(isBusy(apiError(403)), false);
  assert.equal(isBusy(new Error('network down')), false);
});

test('chatModel: a busy main Gemini model hands the question to the backup model', async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (url.includes('main-model')) {
      return new Response(JSON.stringify({ error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } }), { status: 503, headers: { 'content-type': 'application/json' } });
    }
    const chunk = { candidates: [{ content: { parts: [{ text: 'Hello from backup' }], role: 'model' }, finishReason: 'STOP' }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'test-key';
  process.env.GOOGLE_MODEL = 'main-model';
  process.env.GOOGLE_FALLBACK_MODEL = 'backup-model';
  try {
    const result = streamText({ model: chatModel(), prompt: 'hi', maxRetries: 0 });
    assert.equal(await result.text, 'Hello from backup');
    assert.ok(asked[0].includes('main-model') && asked[1].includes('backup-model'));
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY; delete process.env.GOOGLE_MODEL; delete process.env.GOOGLE_FALLBACK_MODEL;
  }
});

test('Hugging Face: chat with a photo goes to the router in OpenAI format, with the HF token', async () => {
  const realFetch = globalThis.fetch;
  let url = '', auth = '', body: any = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    url = String(input); auth = new Headers(init?.headers).get('authorization') ?? ''; body = JSON.parse(String(init?.body));
    const chunk = { id: '1', object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: 'Hi from HF' }, finish_reason: 'stop' }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  process.env.HF_TOKEN = 'hf_test';
  try {
    const result = streamText({
      model: chatModel(), maxRetries: 0,
      messages: [{ role: 'user', content: [{ type: 'image', image: 'aGVsbG8=', mediaType: 'image/jpeg' }, { type: 'text', text: 'What is this receipt?' }] }],
    });
    assert.equal(await result.text, 'Hi from HF');
    assert.equal(url, 'https://router.huggingface.co/v1/chat/completions');
    assert.equal(auth, 'Bearer hf_test');
    assert.equal(body.model, 'google/gemma-4-26B-A4B-it');
    const parts = body.messages[0].content;
    assert.equal(parts[0].type, 'image_url');
    assert.match(parts[0].image_url.url, /^data:image\/jpeg;base64,aGVsbG8=/);
  } finally {
    globalThis.fetch = realFetch; delete process.env.HF_TOKEN;
  }
});

test('Hugging Face: voice goes to the router speech-to-text route as a file with the Whisper model', async () => {
  const realFetch = globalThis.fetch;
  let url = '', form: FormData | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    url = String(input); form = init?.body as FormData;
    return new Response(JSON.stringify({ text: 'Magkano ang utang ko?' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  process.env.HF_TOKEN = 'hf_test';
  try {
    const r = await transcribe({ model: transcriptionModel(), audio: new Uint8Array([1, 2, 3]) });
    assert.equal(r.text, 'Magkano ang utang ko?');
    assert.equal(url, 'https://router.huggingface.co/v1/audio/transcriptions');
    assert.equal(form!.get('model'), 'openai/whisper-large-v3-turbo');
    assert.ok(form!.get('file') instanceof Blob);
    console.log('transcription form fields:', [...form!.keys()].join(', '));
  } finally {
    globalThis.fetch = realFetch; delete process.env.HF_TOKEN;
  }
});

test('Hugging Face: a busy main model hands the question to the backup model', async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const model = JSON.parse(String(init?.body)).model;
    asked.push(model);
    if (asked.length === 1) return new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429, headers: { 'content-type': 'application/json' } });
    const chunk = { id: '1', object: 'chat.completion.chunk', created: 0, model, choices: [{ index: 0, delta: { content: 'backup answer' }, finish_reason: 'stop' }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  process.env.HF_TOKEN = 'hf_test';
  try {
    assert.equal(await streamText({ model: chatModel(), prompt: 'hi', maxRetries: 0 }).text, 'backup answer');
    assert.deepEqual(asked, ['google/gemma-4-26B-A4B-it', 'Qwen/Qwen3-VL-30B-A3B-Instruct']);
  } finally {
    globalThis.fetch = realFetch; delete process.env.HF_TOKEN;
  }
});

test('Claude answers first when ANTHROPIC_API_KEY is set, and Gemini steps in when Anthropic is out of credit', async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    if (url.includes('anthropic.com')) {
      assert.equal(JSON.parse(String(init?.body)).model, 'claude-haiku-5-5');
      return new Response(JSON.stringify({ type: 'error', error: { type: 'billing_error', message: 'credit balance too low' } }), { status: 402, headers: { 'content-type': 'application/json' } });
    }
    const chunk = { candidates: [{ content: { parts: [{ text: 'Gemini here' }], role: 'model' }, finishReason: 'STOP' }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-test'; process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'g-test'; process.env.HF_TOKEN = 'hf_test';
  try {
    assert.equal(await streamText({ model: chatModel(), prompt: 'hi', maxRetries: 0 }).text, 'Gemini here');
    assert.ok(asked[0].includes('api.anthropic.com') && asked[1].includes('gemini-3.5-flash-lite'));
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY; delete process.env.GOOGLE_GENERATIVE_AI_API_KEY; delete process.env.HF_TOKEN;
  }
});

test('free chain: Gemini 3.5 Flash-Lite, then 3.8 Flash, then OpenRouter free Gemma 4 with a photo', async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  let orBody: any = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    if (url.includes('generativelanguage')) {
      return new Response(JSON.stringify({ error: { code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED' } }), { status: 429, headers: { 'content-type': 'application/json' } });
    }
    orBody = JSON.parse(String(init?.body));
    const chunk = { id: '1', object: 'chat.completion.chunk', created: 0, model: orBody.model, choices: [{ index: 0, delta: { content: 'free Gemma' }, finish_reason: 'stop' }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'g-test'; process.env.OPENROUTER_API_KEY = 'or-test';
  try {
    const result = streamText({
      model: chatModel(), maxRetries: 0,
      messages: [{ role: 'user', content: [{ type: 'file', data: 'aGVsbG8=', mediaType: 'image/jpeg' }, { type: 'text', text: 'Receipt?' }] }],
    });
    assert.equal(await result.text, 'free Gemma');
    assert.equal(asked.length, 3);
    assert.ok(asked[0].includes('gemini-3.5-flash-lite') && asked[1].includes('gemini-3.8-flash'));
    assert.equal(asked[2], 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(orBody.model, 'google/gemma-4-31b-it:free');
    assert.equal(orBody.messages[0].content[0].type, 'image_url');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY; delete process.env.OPENROUTER_API_KEY;
  }
});

test('a model that hangs without answering is stopped and the next one is asked', async () => {
  const realFetch = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    if (url.includes('hangs')) {
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
    }
    const chunk = { candidates: [{ content: { parts: [{ text: 'quick answer' }], role: 'model' }, finishReason: 'STOP' }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  process.env.GOOGLE_GENERATIVE_AI_API_KEY = 'g-test'; process.env.GOOGLE_MODEL = 'hangs'; process.env.GOOGLE_FALLBACK_MODEL = 'quick';
  const started = Date.now();
  try {
    assert.equal(await streamText({ model: chatModel(), prompt: 'hi', maxRetries: 0 }).text, 'quick answer');
    assert.ok(asked[0].includes('hangs') && asked[1].includes('quick'));
    assert.ok(Date.now() - started < START_WAIT_MS + 3000);
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY; delete process.env.GOOGLE_MODEL; delete process.env.GOOGLE_FALLBACK_MODEL;
  }
});
