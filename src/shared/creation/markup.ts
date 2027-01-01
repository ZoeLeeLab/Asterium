// A bounded fragment grammar. No DOM parser, script evaluation or raw styles.
export interface ElementSpec { tag: string; attrs: Record<string,string>; children: Piece[] }
export type Piece = ElementSpec | string;
export interface Layout { nodes: Piece[]; interactive: boolean }
export const sourceLimit = 32768;
const groups = ['box','row','column','grid','text','button','meter','value','image','svg'];
const shapes = ['path','circle','rect','line','ellipse','polygon'];
const color = /^(?:#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})|transparent|currentColor|none)$/i;
const id = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
const pair = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}:[^:<>\r\n]{1,64}$/;
const decimal = /^-?\d{1,4}(?:\.\d{1,4})?$/;
const attributes = new Map<string,RegExp>([
  ...['bg','background','color','to','border','fill','stroke'].map(k => [k,color] as const),
  ...['x','y','x1','x2','y1','y2','cx','cy','rx','ry','r','width','height','stroke-width','size','weight','gap','radius','padding','opacity','cols','max'].map(k => [k,decimal] as const),
  ['set',pair],['show',pair],['add',/^[a-zA-Z][a-zA-Z0-9_-]{0,31}:-?\d{1,4}$/],['toggle',id],['name',id],
  ['value',decimal],['default',/^[^:<>\r\n]{1,64}$/],['copy',/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]{1,128}$/u],
  ['path',/^[^<>\r\n]{1,512}$/],['label',/^[^<>]{1,128}$/],
  ['align',/^(left|center|right)$/],['shadow',/^soft$/],['decoration',/^(underline|line-through)$/],
  ['motion',/^(pop|fade)$/],['viewBox',/^-?\d{1,4} -?\d{1,4} [1-9]\d{0,3} [1-9]\d{0,3}$/],
  ['d',/^[Mm][0-9MmZzLlHhVvCcSsQqTtAa., +-]{1,1399}$/],['points',/^[0-9., -]{1,900}$/],
]);
const entities: Record<string,string> = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'" };
const decode = (value: string) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => entities[k]);

export function parseLayout(source: string): Layout | null {
  if (!source || source.length > sourceLimit) return null;
  const root: ElementSpec = { tag:'', attrs:{}, children:[] };
  const stack = [root];
  const token = /<\/?([a-z]+)|[^<]+/y;
  const attr = /\s+([a-zA-Z0-9-]+)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/y;
  const close = /\s*(\/?)>/y;
  let offset = 0, count = 0, motions = 0, paths = 0, interactive = false;
  while (offset < source.length) {
    token.lastIndex = offset;
    const match = token.exec(source);
    if (!match) return null;
    offset = token.lastIndex;
    const parent = stack[stack.length - 1], tag = match[1];
    if (!tag) {
      if (match[0].trim() || parent.tag === 'text') {
        if (parent.tag === 'svg' || shapes.includes(parent.tag)) return null;
        parent.children.push(decode(match[0]));
      }
      continue;
    }
    if (match[0][1] === '/') {
      if (tag !== parent.tag || source[offset++] !== '>') return null;
      stack.pop();
      continue;
    }
    if (++count > 192 || stack.length > 10 || shapes.includes(parent.tag)) return null;
    if (parent.tag === 'svg' ? !shapes.includes(tag) : !groups.includes(tag)) return null;
    if (['button','image'].includes(tag) && stack.some(x => x.tag === 'button')) return null;
    const attrs: Record<string,string> = {};
    for (let i = 0; ; i++) {
      attr.lastIndex = offset;
      const item = attr.exec(source);
      if (!item) break;
      const k = item[1], v = decode(item[2] ?? item[3]);
      if (i >= 24 || !attributes.get(k)?.test(v) || Object.hasOwn(attrs,k)) return null;
      attrs[k] = v;
      offset = attr.lastIndex;
    }
    close.lastIndex = offset;
    const end = close.exec(source);
    if (!end) return null;
    offset = close.lastIndex;
    const actions = ['set','add','toggle','copy'].filter(k => attrs[k]);
    if ((actions.length && attrs.show) || actions.length !== (tag === 'button' ? 1 : 0) || (tag === 'image' && !attrs.path)) return null;
    if (attrs.motion && ++motions > 8) return null;
    if (shapes.includes(tag) && ++paths > 64) return null;
    if (attrs.show || attrs.name || tag === 'button') interactive = true;
    const node: ElementSpec = { tag, attrs, children:[] };
    parent.children.push(node);
    if (!end[1]) stack.push(node);
  }
  return stack.length === 1 && count ? { nodes:root.children, interactive } : null;
}
