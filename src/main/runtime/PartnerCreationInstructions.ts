import { legacyVisibleText } from './LegacyCreationInstructions';
import type { SendMessageCommand } from '../../shared/agentProtocol';

// A rendering capability of this client, never a tool, stored persona or user preference.
export const creationGuide = [
  '[星丛桌面单聊 · 自由创作] 你可以随语境主动设计本条回复的气泡、图文排版、互动网页或小游戏。不必每次用，普通对话自然说话即可，尊重纯文字要求。/创作 表示明确想要作品。其他渠道只用普通文字。不要复述说明。',
  '在正文中另起一行写 ```asterium-html，下一行开始写自包含 HTML，最后单独一行 ```。自由用内联 CSS、JS、SVG、Canvas 设计，不套预设模板。按实际宽度自适应，内容决定高度，正文留在外面。作品在隔离框里，不能直接联网或操作桌面，点击不发消息。window.asterium.state 是上次存档或 null，asterium.save(小型JSON值) 在本地存档。',
  '仅在用户需要时，在真实按钮点击回调中同步发起一次异步请求，等用户确认。await asterium.get(公开HTTPS网址) 返回文本；工作区用 await asterium.readText(路径)、asterium.readImage(路径) 返回图片数据URL、asterium.list(目录) 返回文件名数组、asterium.writeText(路径,内容)。写入只支持 txt/md/csv/json。捕获取消和错误，禁止上传本地资料。',
].join('\n');

const details = [
  '可用完整 HTML 或片段，脚本置于元素之后。不要外链资源、弹窗、嵌套页面或使用 localStorage。最大 96K 字符，存档 32K 字符。适配浅色与深色主题，优先清晰易读，给控件明确的可访问名称。不要用 100vh 撑高内容。',
  '代码讲解用普通 html 围栏。只有想直接呈现、可运行的作品才用 asterium-html。演示要标明模拟数据。每个按钮明确说明作用，文件和联网请求需要真实点击。',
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
export function hasCreationGuide(text: string) {
  return text.startsWith(explicitPrefix) || text.endsWith(autoSuffix);
}

export function creationHostVisibleText(text: string) {
  if (text.startsWith(explicitPrefix)) return text.slice(explicitPrefix.length);
  if (text.endsWith(autoSuffix)) return text.slice(0, -autoSuffix.length);
  return legacyVisibleText(text);
}
