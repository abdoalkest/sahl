/**
 * One key for one piece of work, not one key for one HTTP attempt.
 *
 * A write that fails on a dropped connection and is tried again is the same
 * piece of work, and the API must see the same key both times or the student
 * ends up with two orders. A second order that genuinely happens later is a
 * different piece of work, and must not be folded into the first: the key is
 * dropped the moment the call succeeds, so the next click mints a fresh one.
 *
 * The signature is the method, the path and the body, so changing what is being
 * asked for (another seat, another quantity) is a new key by construction.
 */

type Entry = { key: string; at: number };

/* Long enough to cover a retry after a network drop, short enough that a stale
   entry is never reused the next morning. */
const TTL_MS = 15 * 60_000;

const pending = new Map<string, Entry>();

const signatureOf = (method: string, path: string, body: BodyInit | null | undefined): string => {
  const text = typeof body === 'string' ? body : body ? String(body) : '';
  return `${method.toUpperCase()} ${path} ${text}`;
};

const mint = (): string => {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

/** The key this piece of work already has, or a new one it keeps until it lands. */
export function keyFor(method: string, path: string, body?: BodyInit | null): string {
  const signature = signatureOf(method, path, body);
  const now = Date.now();
  const existing = pending.get(signature);
  if (existing && now - existing.at < TTL_MS) return existing.key;
  const entry = { key: mint(), at: now };
  pending.set(signature, entry);
  return entry.key;
}

/** The work landed: the next identical request is a new piece of work. */
export function settle(method: string, path: string, body?: BodyInit | null): void {
  pending.delete(signatureOf(method, path, body));
}

/** A test needs a clean slate; nothing else should call this. */
export function forgetAll(): void {
  pending.clear();
}

/**
 * "That request is still being processed" is not a refusal, it is a "not yet".
 *
 * The API answers the second of two identical writes with a 409 while the first
 * one is still open. Showing that to the person is worse than useless: they read
 * it as a failure, press again, and by then the first write has landed and the
 * key has been dropped, so the retry becomes a second order. The caller keeps the
 * same key and asks again until there is a real answer.
 */
export const isStillProcessing = (status: number, message?: string | null): boolean =>
  status === 409 && /still being processed|قيد التنفيذ/i.test(message ?? '');

export const RETRY_DELAY_MS = 400;
export const RETRY_LIMIT = 12;
