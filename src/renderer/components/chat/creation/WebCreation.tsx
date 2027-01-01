import { useEffect, useRef, useState, type ReactNode } from 'react';
import { creationFrameUrl, creationSourceLimit, creationStateLimit } from '../../../../shared/creationWeb';
import { loadCreationProgress } from '../../../app/creationProgress';
import { observeFrame, reserveHeight, setHeight } from './runtime/framePool';
import './webCreation.css';

interface Props { scope: string; slot: number; source: string; fallback: ReactNode }

// The frame never receives a conversation id, the desktop bridge or another
// card's storage key. Only the parent retains the capability to request IO.
export function WebCreation({ scope, slot, source, fallback }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const resume = useRef<() => void>(undefined);
  const [error, setError] = useState(false);
  const [temporary, setTemporary] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const supported = source.length > 0 && source.length <= creationSourceLimit && Boolean(window.asteriumCreation);
  useEffect(() => {
    const container = host.current;
    if (!container || error || !supported) return;
    const [conversationId, , , partnerId] = JSON.parse(scope) as string[];
    const key = scope + ':' + slot;
    reserveHeight(container,key);
    const pool = observeFrame({element:container, pause:setPaused, start:open});
    resume.current = pool.resume;
    function open() {
      const frame = document.createElement('iframe');
      frame.title = '伙伴创作';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.referrerPolicy = 'no-referrer';
      frame.src = creationFrameUrl;
      const port = new MessageChannel();
      const progress = loadCreationProgress(scope, slot, source).catch(() => undefined);
      let closed = false, started = false, height = 0, beat = Date.now();
      let resize = 0;
      const syncTheme = () => {
        if (!started || closed) return;
        const {fontFamily,fontSize,lineHeight,color} = getComputedStyle(container!);
        port.port1.postMessage({type:'theme',fontFamily,fontSize,lineHeight,color});
      };
      const themeObserver = new MutationObserver(syncTheme);
      themeObserver.observe(document.documentElement, {attributes:true});
      frame.onload = async () => {
        if (started || closed) return;
        started = true;
        const storage = await progress;
        if (closed) return;
        if (!storage) setTemporary(true);
        frame.contentWindow?.postMessage({ type:'render', source, saved:storage?.saved }, '*', [port.port2]);
        syncTheme();
      };
      port.port1.onmessage = async ({ data }) => {
        if (closed || !data) return;
        if (data.type === 'size' && Number.isFinite(data.height)) {
          height = Math.max(28, Math.min(2400, Math.ceil(data.height)));
          if (!resize) resize = requestAnimationFrame(() => {
            resize = 0;
            if (frame.style.height === height + 'px') return;
            frame.style.height = height + 'px';
            setHeight(container!,key,height);
          });
        } else if (data.type === 'ready' || data.type === 'alive') {
          beat = Date.now();
        } else if (data.type === 'save' && typeof data.state === 'string' && data.state.length <= creationStateLimit) {
          // The frame already coalesces rapid changes. Start the write before a possible reload.
          void progress.then(p => p?.save(data.state)).catch(() => { if (!closed) setTemporary(true); });
        } else if (data.type === 'io' && Number.isSafeInteger(data.id)) {
          try {
            if (document.hidden || !frame.isConnected) throw Error();
            const value = await window.asteriumCreation!.request({ conversationId, partnerId }, data.input);
            if (!closed) port.port1.postMessage({ id:data.id, value });
          } catch {
            if (!closed) port.port1.postMessage({ id:data.id, error:'请求已取消、超出授权范围或暂时不可用' });
          }
        }
      };
      const resetWatchdog = () => { beat = Date.now(); };
      document.addEventListener('visibilitychange', resetWatchdog);
      const watchdog = window.setInterval(() => {
        if (document.hidden) beat = Date.now();
        if (Date.now() - beat > 12000) setError(true);
      }, 3000);
      container!.append(frame);
      return () => {
        themeObserver.disconnect();
        cancelAnimationFrame(resize);
        closed = true;
        clearInterval(watchdog);
        document.removeEventListener('visibilitychange', resetWatchdog);
        port.port1.close();
        frame.remove();
      };
    }
    return () => { pool.disconnect(); resume.current = undefined; };
  }, [scope, slot, source, supported, error, attempt]);
  if (!supported || error) return <div className="creation-web-error">
    <details><summary>这张作品没能显示，查看原文</summary>{fallback}</details>
    {supported && <button type="button" onClick={() => { setAttempt(n => n + 1); setError(false); }}>重新加载</button>}
  </div>;
  return <>
    <div className="creation-web" ref={host}>
      {paused && <button type="button" onClick={() => resume.current?.()}>继续互动</button>}
    </div>
    {temporary && <small role="status">进度暂时无法保存，离开后可能重置。</small>}
  </>;
}
