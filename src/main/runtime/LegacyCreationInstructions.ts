// Read-only recognition of the exact framing sent by the original desktop client.
const creationGuide = [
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

// Match the exact Beta.2 framing without treating it as the current guide.
const webGuide = [
  '[星丛桌面单聊 · 自由创作] 你可以随语境主动设计本条回复的气泡、图文排版、互动网页或小游戏。不必每次用，普通对话自然说话即可，尊重纯文字要求。/创作 表示明确想要作品。其他渠道只用普通文字。不要复述说明。',
  '在正文中另起一行写 ```asterium-html，下一行开始写自包含 HTML，最后单独一行 ```。自由用内联 CSS、JS、SVG、Canvas 设计，不套预设模板。按实际宽度自适应，内容决定高度，正文留在外面。作品在隔离框里，不能直接联网或操作桌面，点击不发消息。window.asterium.state 是上次存档或 null，asterium.save(小型JSON值) 在本地存档。',
  '仅在用户需要时，在真实按钮点击回调中同步发起一次异步请求，等用户确认。await asterium.get(公开HTTPS网址) 返回文本；工作区用 await asterium.readText(路径)、asterium.readImage(路径) 返回图片数据URL、asterium.list(目录) 返回文件名数组、asterium.writeText(路径,内容)。写入只支持 txt/md/csv/json。捕获取消和错误，禁止上传本地资料。',
].join('\n');

const webDetails = [
  '可用完整 HTML 或片段，脚本置于元素之后。不要外链资源、弹窗、嵌套页面或使用 localStorage。最大 96K 字符，存档 32K 字符。适配浅色与深色主题，优先清晰易读，给控件明确的可访问名称。不要用 100vh 撑高内容。',
  '代码讲解用普通 html 围栏。只有想直接呈现、可运行的作品才用 asterium-html。演示要标明模拟数据。每个按钮明确说明作用，文件和联网请求需要真实点击。',
].join('\n');

const webExplicit = webGuide + '\n' + webDetails;
const webPrefix = webExplicit + '\n\n[用户本轮消息]\n';
const webSuffix = '\n\n' + webGuide;

export function legacyVisibleText(text: string) {
  if (text.startsWith(webPrefix)) return text.slice(webPrefix.length);
  if (text.endsWith(webSuffix)) return text.slice(0, -webSuffix.length);
  if (text.startsWith(explicitPrefix)) return text.slice(explicitPrefix.length);
  if (text.endsWith(autoSuffix)) return text.slice(0, -autoSuffix.length);
  return text;
}
