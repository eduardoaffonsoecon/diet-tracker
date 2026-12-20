import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError, request, timeoutSignal } from './http.js';

// Fetch que só termina quando o sinal é abortado.
const hangingFetch = (_url, { signal }) =>
  new Promise((_resolve, reject) => {
    const keepAlive = setTimeout(() => {}, 60_000);
    signal.addEventListener('abort', () => {
      clearTimeout(keepAlive);
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    });
  });

test('request devolve a resposta, o JSON ou um HttpError com o status', async () => {
  const fetchImpl = async (url, options) => ({
    ok: url.endsWith('ok'),
    status: url.endsWith('ok') ? 200 : 400,
    json: async () => ({ method: options.method ?? 'GET', hasSignal: options.signal instanceof AbortSignal }),
  });
  assert.equal((await request(fetchImpl, '/ok')).status, 200);
  assert.deepEqual(await request(fetchImpl, '/ok', { json: true, method: 'PUT' }), { method: 'PUT', hasSignal: true });
  await assert.rejects(request(fetchImpl, '/erro'), (error) => error instanceof HttpError && error.status === 400);
});

test('request desiste depois do tempo limite', async () => {
  await assert.rejects(request(hangingFetch, '/lento', { timeoutMs: 15 }), (error) => error.name === 'TimeoutError');
});

test('sem AbortSignal.timeout, o tempo limite usa AbortController', async () => {
  const original = AbortSignal.timeout;
  AbortSignal.timeout = undefined;
  try {
    const { signal, clear } = timeoutSignal(15);
    assert.equal(signal.aborted, false);
    clear(); // limpar o timer não aborta
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(signal.aborted, false);
    await assert.rejects(request(hangingFetch, '/lento', { timeoutMs: 15 }), (error) => error.name === 'AbortError');
  } finally {
    AbortSignal.timeout = original;
  }
});
