import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APICallError, streamText } from 'ai';
import { chatModel, isBusy } from './models.ts';

const apiError = (statusCode: number) =>
  new APICallError({ message: 'x', url: 'https://example.test', requestBodyValues: {}, statusCode, isRetryable: true });

test('isBusy: overloaded, out of quota and server errors let another model try', () => {
  assert.equal(isBusy(apiError(503)), true);
  assert.equal(isBusy(apiError(429)), true);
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
