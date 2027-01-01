import { z } from 'zod';

const color = z.string().regex(/^#[\da-f]{6}$/i);
const short = z.string().trim().min(1).max(32);
const line = z.string().trim().min(1).max(400);
// A fixed viewBox and plain path data let partners draw without importing SVG markup or URLs.
const path = z.object({
  d: z.string().max(1400).regex(/^[Mm][\d.,\s+\-MmLlHhVvQqCcSsTtAaZz]+$/),
  fill: color, stroke: color.optional(),
}).strict();
const drawing = z.array(path).min(1).max(48);
const paper = z.object({
  art: drawing.optional(),
  title: short.optional(), text: line, sign: short.optional(), icon: z.string().max(12).optional(),
  bg: color.optional(), ink: color.optional(), border: color.optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  shape: z.enum(['bubble', 'note', 'pill']).optional(),
}).strict();
const columns = z.array(paper).min(2).max(3);
const panel = z.union([paper, z.object({ columns }).strict()]);
const meter = z.object({ name: short, value: z.int().min(0).max(100), color: color.optional() }).strict();
const button = z.object({
  label: short, say: z.union([line, z.array(line).min(1).max(10)]),
  change: z.array(z.int().min(-100).max(100)).max(4).optional(),
  icon: z.string().max(12).optional(),
}).strict();

const maxBlocks = 12;
const spec = z.object({
  blocks: z.array(panel).max(maxBlocks).default([]),
  columns: columns.optional(),
  title: short.optional(), text: line.optional(), icon: z.string().max(12).optional(),
  scene: z.enum(['moon', 'meadow']).optional(), art: drawing.optional(),
  meters: z.array(meter).max(4).default([]), buttons: z.array(button).max(6).default([]),
}).strict().transform(({ blocks, columns, ...card }) => ({
  ...card, blocks: columns ? [...blocks, { columns }] : blocks,
})).refine(card => card.blocks.length <= maxBlocks);

export type Creation = z.infer<typeof spec>;
export type Paper = z.infer<typeof paper>;
export interface Progress { values: number[]; counts: number[]; last: number }
export const MAX_CREATION_LENGTH = 16_384;

export function parseCreation(source: string) {
  if (source.length > MAX_CREATION_LENGTH) return;
  try {
    const card = spec.parse(JSON.parse(source));
    if (card.art && card.scene) return;
    if (!card.blocks.length && !card.text && !card.title && !card.art && !card.scene) return;
    if (card.buttons.some(b => (b.change?.length ?? 0) > card.meters.length)) return;
    return card;
  } catch { return; }
}

export function initialProgress(card: Creation): Progress {
  return { values: card.meters.map(m => m.value), counts: card.buttons.map(() => 0), last: -1 };
}

export function validProgress(card: Creation, saved: unknown): saved is Progress {
  const p = saved as Progress | undefined;
  return !!p && Array.isArray(p.values) && p.values.length === card.meters.length
    && p.values.every(n => Number.isInteger(n) && n >= 0 && n <= 100)
    && Array.isArray(p.counts) && p.counts.length === card.buttons.length
    && p.counts.every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000)
    && Number.isInteger(p.last) && p.last >= -1 && p.last < card.buttons.length;
}

export function interact(card: Creation, p: Progress, index: number): Progress {
  const change = card.buttons[index].change;
  return {
    last: index,
    counts: p.counts.map((n, i) => i === index ? (n % 1_000_000) + 1 : n),
    values: p.values.map((n, i) => Math.max(0, Math.min(100, n + (change?.[i] ?? 0)))),
  };
}

export function responseText(card: Creation, p: Progress) {
  const say = card.buttons[p.last]?.say;
  if (!say) return card.text;
  const n = p.counts[p.last];
  return (typeof say === 'string' ? say : say[(n - 1) % say.length]).replaceAll('{n}', String(n));
}
