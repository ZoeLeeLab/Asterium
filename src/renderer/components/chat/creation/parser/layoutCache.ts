import { parseLayout, sourceLimit, type Layout } from '../../../../../shared/creation/markup';

// Single queue for large fragments. Deduplicate identical requests and cap the
// retained source and tree count independently of conversation length.
const cache = new Map<string, Layout | null>();
let chars = 0;
function remember(source: string, layout: Layout | null) {
  if (!cache.has(source)) chars += source.length;
  cache.set(source, layout);
  for (const oldest of cache.keys()) {
    if (cache.size <= 96 && chars <= 256 * 1024) break;
    cache.delete(oldest);
    chars -= oldest.length;
  }
  return layout;
}

type Listener = (layout: Layout | null) => void;
const queue = new Map<string,Set<Listener>>();
let worker: Worker | undefined, current: string | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
function stop() {
  clearTimeout(timer);
  worker?.terminate();
  worker = undefined;
}
function finish(layout: Layout | null) {
  if (!current) return;
  clearTimeout(timer);
  const source = current;
  current = undefined;
  remember(source, layout);
  const listeners = queue.get(source);
  queue.delete(source);
  listeners?.forEach(cb => cb(layout));
  if (queue.size) pump();
  else timer = setTimeout(stop, 3000);
}
function pump() {
  if (current || !queue.size) return;
  clearTimeout(timer);
  current = queue.keys().next().value!;
  const fallback = () => {
    stop();
    if (current) finish(parseLayout(current));
  };
  try {
    worker ??= import.meta.env.DEV
      ? new Worker(new URL('./layoutWorker.ts', import.meta.url), { type: 'module' })
      : new Worker(new URL('./layoutWorker.ts', import.meta.url));
    worker.onmessage = e => finish(e.data);
    worker.onerror = worker.onmessageerror = fallback;
    worker.postMessage(current);
    timer = setTimeout(fallback, 4000);
  } catch { fallback(); }
}

export function quickLayout(source: string) {
  if (source.length > sourceLimit) return null;
  if (cache.has(source)) return cache.get(source);
  if (source.length <= 4096 || typeof Worker === 'undefined') return remember(source, parseLayout(source));
}

export function requestLayout(source: string, cb: Listener) {
  const ready = quickLayout(source);
  if (ready !== undefined) { cb(ready); return; }
  const listeners = queue.get(source) ?? new Set<Listener>();
  listeners.add(cb);
  queue.set(source, listeners);
  pump();
  return () => {
    listeners.delete(cb);
    if (!listeners.size && current !== source && queue.get(source) === listeners) queue.delete(source);
  };
}
