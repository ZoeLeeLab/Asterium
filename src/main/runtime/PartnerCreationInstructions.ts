import type { SendMessageCommand } from '../../shared/agentProtocol';

// A rendering capability of this client, never a tool, stored persona or user preference.
export const creationGuide = [
  '[星丛桌面单聊 · 可选排版] 你可以主动送一张短笺、图文对照或可玩的小卡片，自行看语境和心情决定。普通聊天自然说话，尊重纯文字要求，不必每次用，不复述说明。/创作 表示用户明确想要卡片。',
  '可在正文间独立一行写 ```asterium，下一行写严格 JSON 对象，再独立一行 ```。短笺示例 {"blocks":[{"text":"晚安","bg":"#eeeaff","ink":"#453b65","sign":"☽"}]}。文字块可选 shape(bubble/pill/note)、icon、title、align(left/center/right)、border。分栏用 {"columns":[{"text":"左"},{"text":"右"}]} 作为一个块。颜色 #RRGGBB。',
  '互动示例 {"scene":"moon","meters":[{"name":"快乐","value":60}],"buttons":[{"label":"摸摸","say":"蹭蹭你","change":[10]}]}。scene 可用 moon 月兔或 meadow 小羊，也可用 art 数组代替 scene 自绘 400×180 插画，元素如 {"d":"SVG路径","fill":"#ffeeff"}。可加 title、text，数值 0–100。按钮只在本地更新，不回传。卡片不用脚本、HTML、文件或工具。其他渠道只写普通文字。',
].join('\n');

const details = [
  '只装饰文字时只写 blocks。最多 12 块，每块必填 text，可选 title、icon、sign、art、bg、ink、border、shape(bubble/note/pill)、align(left/center/right)。可用 {"columns":[两个或三个文字块]} 并排。颜色只用 #RRGGBB。',
  '互动区可选 title、text、icon、scene(moon 月兔/meadow 小羊)，也可用 art 代替 scene 自绘，画布 400×180，最多 48 个 {"d":"SVG路径数据","fill":"#RRGGBB"}。最多 4 个 meters（name、0 到 100 整数 value、可选 color），最多 6 个 buttons（label、say 必填，可选 icon 和按仪表顺序增减的整数数组 change）。say 可为文字或循环文字数组，{n} 为本按钮点击次数。按钮只改变本地显示，不回传给你。标题和标签最多 32 字，正文每段最多 400 字，整卡不超过 16K，不添加其他字段。',
].join('\n');

const explicitGuide = creationGuide + '\n' + details;
const explicitPrefix = explicitGuide + '\n\n[用户本轮消息]\n';
const autoSuffix = '\n\n' + creationGuide;

export function creationInstructions(command: SendMessageCommand) {
  if (command.replyFormat !== 'asterium' || (command.route && command.route.scope !== 'single')
    || command.sourceMessage?.channelJobId || command.sourceMessage?.automationRunId) return '';
  const text = command.sourceMessage?.content ?? command.content.text;
  if (/^\s*\/创作(?:\s|$)/u.test(text)) return explicitGuide;
  return /^\s*\//u.test(text) ? '' : creationGuide;
}

// Text-only hosts have no separate system channel. Do not alter native commands,
// empty attachment captions or messages that would no longer fit the host.
export function creationHostText(command: SendMessageCommand, known: boolean, limit = 8000) {
  const original = command.content.text;
  const guide = creationInstructions(command);
  if (!guide || !original.trim() || (known && guide === creationGuide)) return original;
  const expanded = guide === explicitGuide ? explicitPrefix + original : original + autoSuffix;
  return expanded.length <= limit ? expanded : original;
}

// Match only the exact, app-supplied framing on host history readback.
export function creationHostVisibleText(text: string) {
  if (text.startsWith(explicitPrefix)) return text.slice(explicitPrefix.length);
  if (text.endsWith(autoSuffix)) return text.slice(0, -autoSuffix.length);
  return text;
}
