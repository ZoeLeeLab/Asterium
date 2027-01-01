import { createElement, memo, useCallback, useContext, useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { ElementSpec, Layout, Piece } from '../../../../../shared/creation/markup';
import { ReplyContext, type ReplyState } from '../runtime/replyState';
import { quickLayout, requestLayout } from '../parser/layoutCache';
import './native.css';

type Attr = ElementSpec['attrs'];
function number(value: string, min: number, max: number, initial: number) {
  return value === undefined ? initial : Math.max(min, Math.min(max, Number(value)));
}

function appearance(a: Attr, tag: string): CSSProperties {
  const bg = a.bg ?? a.background;
  const style: CSSProperties = {
    color: a.color, background: bg && a.to ? 'linear-gradient(125deg,' + bg + ',' + a.to + ')' : bg,
    border: a.border ? '1px solid ' + a.border : undefined,
    textAlign: a.align as CSSProperties['textAlign'], textDecoration: a.decoration,
    boxShadow: a.shadow && '0 3px 10px #0001',
  };
  if (a.padding) style.padding = number(a.padding,0,36,0);
  if (a.radius) style.borderRadius = number(a.radius,0,100,0);
  if (a.opacity) style.opacity = number(a.opacity,.25,1,1);
  if (a.size) style.fontSize = number(a.size,10,48,14) + 'px';
  if (a.weight) style.fontWeight = number(a.weight,100,900,400);
  if (a.width) style.width = number(a.width,1,1200,1);
  if (a.height) style.minHeight = number(a.height,1,380,1);
  if (a.gap) style.gap = number(a.gap,0,40,8);
  if (tag === 'grid') style.gridTemplateColumns = 'repeat(auto-fit,minmax(min(100%,max(96px,calc(' +
    100 / Math.floor(number(a.cols,1,6,2)) + '% - ' + number(a.gap,0,40,8) + 'px))),1fr))';
  return style;
}

function useVariable(store: ReplyState, key: string) {
  const subscribe = useCallback((cb: () => void) => store.subscribe(key,cb), [store,key]);
  return useSyncExternalStore(subscribe, () => store.read(key));
}

function LocalImage({a, store}: {a: Attr; store: ReplyState}) {
  const [url,setUrl] = useState('');
  const [status,setStatus] = useState('');
  if (url) return <img loading="lazy" alt={a.label ?? '工作区图片'} src={url} width={number(a.width,16,960,240)} />;
  return <button type="button" disabled={status === '读取中'} onClick={async event => {
    event.stopPropagation();
    event.preventDefault();
    if (!event.nativeEvent.isTrusted) return;
    setStatus('读取中');
    try {
      const result = await window.asteriumCreation!.request({conversationId:store.conversationId,partnerId:store.partnerId},
        {action:'readImage',target:a.path});
      if (!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(result)) throw Error();
      setUrl(result);
    } catch { setStatus('未读取，点击重试'); }
  }}>{status || a.label || '查看图片'} · {a.path}</button>;
}

function draw({attrs:a,children}: ElementSpec) {
  return <svg aria-label={a.label} viewBox={a.viewBox ?? '0 0 100 100'} width={number(a.width,8,960,96)}
    height={a.height ? number(a.height,8,480,96) : undefined} fill={a.fill ?? 'currentColor'} stroke={a.stroke}>
    {children.map((shape,i) => {
      if (typeof shape === 'string') return null;
      const {x,y,x1,y1,x2,y2,cx,cy,r,rx,ry,width,height,d,points,fill,stroke,opacity} = shape.attrs;
      return createElement(shape.tag,{key:i,x,y,x1,y1,x2,y2,cx,cy,r,rx,ry,width,height,d,points,fill,stroke,opacity,
        strokeWidth:number(shape.attrs['stroke-width'],0,24,1)});
    })}
  </svg>;
}

function renderPieces(items: Piece[], store: ReplyState): ReactNode {
  return items.map((piece,i) => typeof piece === 'string' ? piece : <Node key={i} item={piece} store={store} />);
}

const Node = memo(function Node({item,store}: {item: ElementSpec; store: ReplyState}) {
  const {attrs:a,tag} = item;
  const [visibleKey,visibleTarget] = (a.show ?? '').split(':');
  const visibleValue = useVariable(store,visibleKey) ?? a.default ?? '0';
  const [key,target] = (a.set ?? a.add ?? a.toggle ?? a.name ?? '').split(':');
  const current = useVariable(store,key) ?? a.default ?? '0';
  const [feedback,setFeedback] = useState('');
  if (a.show && visibleValue !== visibleTarget) return null;
  if (tag === 'svg') return draw(item);
  if (tag === 'image') return <LocalImage key={a.path} a={a} store={store} />;
  const style = appearance(a, tag);
  const props = {style, className:'reply-ui-' + tag, 'data-motion':a.motion, 'aria-label':a.label};
  if (tag === 'meter') return <progress {...props} max={number(a.max,1,9999,100)} value={Number(a.value ?? current) || 0} />;
  if (tag === 'value') return <span {...props}>{current}</span>;
  const contents = renderPieces(item.children,store);
  if (tag !== 'button') return <span {...props}>{contents}</span>;
  return <button {...props} type="button" aria-pressed={a.set ? current === target : a.toggle ? current === '1' : undefined}
    onClick={async event => {
      event.stopPropagation();
      event.preventDefault();
      if (a.copy) {
        if (!event.nativeEvent.isTrusted) return;
        try { await navigator.clipboard.writeText(a.copy); setFeedback('已复制'); }
        catch { setFeedback('复制失败'); }
      } else if (a.toggle) store.change(a.toggle,current === '1' ? '0' : '1');
      else if (a.set) store.change(key,target);
      else store.change(key,String(Math.max(-999999,Math.min(999999,(Number(current)||0) + Number(target)))));
    }}>{contents}{a.copy && <small> {a.copy} {feedback}</small>}</button>;
});

function StorageStatus({store}: {store: ReplyState}) {
  return useVariable(store,'$temporary') === 'true' ? <small role="status">本次互动进度暂时无法保存</small> : null;
}

export const NativeLayout = memo(function NativeLayout({source,inline}: {source:string;inline?:boolean}) {
  const store = useContext(ReplyContext);
  const [loaded,setLoaded] = useState<{source:string; layout: Layout | null}>();
  const quick = store ? quickLayout(source) : null;
  const layout = loaded?.source === source ? loaded.layout : quick;
  useEffect(() => {
    if (quick === undefined) return requestLayout(source, layout => setLoaded({source,layout}));
  }, [source,quick]);
  if (layout === undefined) return <span role="status">正在排版…</span>;
  if (!store || !layout) return inline ? <code>{source}</code> :
    <details className="creation-invalid"><summary>这段排版没能显示，查看原文</summary><pre>{source}</pre></details>;
  return <span className={inline ? 'reply-ui reply-ui-inline' : 'reply-ui'}>
    {renderPieces(layout.nodes,store)}
    {layout.interactive && <StorageStatus store={store} />}
  </span>;
});
