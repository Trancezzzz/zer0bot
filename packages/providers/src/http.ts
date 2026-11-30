export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`HTTP ${status}: ${extractMessage(body)}`);
  }
}

function extractMessage(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    const msg = typeof j.error === 'string' ? j.error : (j.error?.message ?? j.message);
    if (msg) return msg;
  } catch {
    /* not JSON */
  }
  return body.slice(0, 300);
}

export interface RetryOptions {
  retries?: number;
  /** Time allowed until response headers arrive, per attempt. */
  timeoutMs?: number;
  baseDelayMs?: number;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(signal.reason)), { once: true });
  });

function retryAfterMs(res: Response): number | null {
  const h = res.headers.get('retry-after');
  if (!h) return null;
  const secs = Number(h);
  if (!Number.isNaN(secs)) return secs * 1000;
  const date = Date.parse(h);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

/** fetch with retries on 429/5xx/network errors, honouring Retry-After, plus a headers timeout. */
export async function fetchWithRetry(
  url: string,
  init: RequestInit & { signal?: AbortSignal },
  { retries = 3, timeoutMs = 60_000, baseDelayMs = 500 }: RetryOptions = {},
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, ctrl.signal]) : ctrl.signal;
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal });
    } catch (err) {
      clearTimeout(timer);
      if (init.signal?.aborted || attempt >= retries) throw err;
      await sleep(baseDelayMs * 2 ** attempt, init.signal);
      continue;
    } finally {
      clearTimeout(timer);
    }
    if (res.ok) return res;
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= retries) throw new HttpError(res.status, await res.text());
    await res.body?.cancel();
    await sleep(Math.min(retryAfterMs(res) ?? baseDelayMs * 2 ** attempt, 30_000), init.signal);
  }
}

async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      yield buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
    }
  }
  if (buf) yield buf;
}

/** Parses a text/event-stream body into { event, data } messages. */
export async function* sse(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: string }> {
  let event = 'message';
  let data: string[] = [];
  for await (const line of lines(body)) {
    if (line === '') {
      if (data.length) yield { event, data: data.join('\n') };
      event = 'message';
      data = [];
    } else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    else if (line.startsWith('event:')) event = line.slice(6).trim();
  }
  if (data.length) yield { event, data: data.join('\n') };
}

/** Parses newline-delimited JSON. */
export async function* ndjson<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  for await (const line of lines(body)) if (line.trim()) yield JSON.parse(line) as T;
}

export const joinUrl = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`;
