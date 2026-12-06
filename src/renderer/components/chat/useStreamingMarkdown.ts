import { useEffect, useRef, useState } from 'react';

interface MarkdownSnapshot {
  source: string;
  tree?: string;
  plain?: boolean;
}

const inlineParseLimit = 8 * 1024;
const workerTimeoutMs = 5_000;

export function useStreamingMarkdown(source: string, streaming: boolean, deferLongParse = false): MarkdownSnapshot {
  const [snapshot, setSnapshot] = useState<MarkdownSnapshot>();
  const [firstLongSource, setFirstLongSource] = useState<string>();
  const [workerFailed, setWorkerFailed] = useState(false);
  const finishing = firstLongSource !== undefined && snapshot?.source !== source;
  const parseOffThread = (streaming || (deferLongParse && snapshot?.source !== source) || finishing) && source.length >= inlineParseLimit && typeof Worker === 'function' && !workerFailed;
  const enqueue = useRef<((text: string) => void) | undefined>(undefined);
  const matchingSnapshot = snapshot && source.startsWith(snapshot.source) ? snapshot : undefined;
  // Show the first long update immediately, then keep that text visible
  // until the worker supplies a matching snapshot.
  if (parseOffThread && !matchingSnapshot && (firstLongSource === undefined || !source.startsWith(firstLongSource))) {
    setFirstLongSource(source);
  }
  const display = matchingSnapshot?.source === source
    ? matchingSnapshot
    : parseOffThread
      ? matchingSnapshot ?? { source: firstLongSource ?? source, plain: deferLongParse }
      : { source };

  useEffect(() => {
    if (!parseOffThread) return;
    let worker: Worker;
    try {
      worker = import.meta.env.DEV
        ? new Worker(new URL('./chatMarkdownWorker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./chatMarkdownWorker.ts', import.meta.url));
    } catch {
      const timer = setTimeout(() => setWorkerFailed(true), 0);
      return () => clearTimeout(timer);
    }

    let pending: string | undefined;
    let inFlight: string | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const stop = () => {
      if (disposed) return;
      disposed = true;
      clearTimeout(timeout);
      enqueue.current = undefined;
      worker.terminate();
    };
    const fail = () => {
      if (disposed) return;
      stop();
      setWorkerFailed(true);
    };
    const sendPending = () => {
      if (inFlight !== undefined || pending === undefined) return;
      inFlight = pending;
      pending = undefined;
      timeout = setTimeout(fail, workerTimeoutMs);
      try { worker.postMessage(inFlight); } catch { fail(); }
    };
    enqueue.current = (text) => {
      if (text === inFlight) {
        pending = undefined;
        return;
      }
      pending = text;
      sendPending();
    };
    worker.onmessage = (event: MessageEvent<string | null>) => {
      if (disposed) return;
      if (typeof event.data !== 'string' || inFlight === undefined) {
        fail();
        return;
      }
      clearTimeout(timeout);
      setSnapshot({ source: inFlight, tree: event.data });
      inFlight = undefined;
      sendPending();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    return stop;
  }, [parseOffThread]);

  useEffect(() => { enqueue.current?.(source); }, [parseOffThread, source]);
  return display;
}
