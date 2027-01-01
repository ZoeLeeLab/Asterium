// Synthetic reply composed solely of the public primitives. The app contains no
// knowledge of these palettes or of the drawing.
const themes = [
  ['奶油小羊','#fff9eb','#ffe4ae','#814e27'],
  ['雾蓝来信','#eff7ff','#bed8f2','#29466b'],
  ['雨后紫藤','#fbf6ff','#d7c4fc','#523a79'],
  ['蜜桃晚霞','#fff1ef','#ffc9c0','#813950'],
  ['玫瑰茶会','#fff3f9','#e8bcd4','#734366'],
  ['午夜星河','#222946','#424377','#fff1c6'],
];

const sheep = `<svg width="84" viewBox="0 0 100 90" label="趴着的小羊">
<path fill="#ffd36c" d="M82 0L86 9L96 11L89 18L91 27L82 22L73 27L75 18L68 11L78 9Z"/>
<path fill="#fffdfa" stroke="#805d4c" stroke-width="2" d="M19 45Q7 22 28 22Q35 4 52 16Q74 8 78 32Q99 44 86 60Q92 82 64 80L32 81Q7 82 14 61Q0 54 19 45Z"/>
<ellipse fill="#ffdab4" cx="50" cy="52" rx="29" ry="22" stroke="#805d4c" stroke-width="2"/>
<path fill="#f3b195" stroke="#805d4c" stroke-width="2" d="M29 31Q-1 33 6 48Q12 57 29 31ZM71 31Q101 33 94 48Q88 57 71 31Z"/>
<circle cx="39" cy="50" r="3" fill="#52392e"/><circle cx="61" cy="50" r="3" fill="#52392e"/>
<path fill="none" stroke="#52392e" stroke-width="2" d="M45 57Q47 64 50 58Q53 64 55 57"/>
<path fill="#fffdfa" stroke="#805d4c" stroke-width="2" d="M28 32Q31 17 43 23Q55 14 63 25Q78 25 73 36Q66 43 56 37Q50 43 41 38Q31 40 28 32Z"/>
</svg>`;
const choices = themes.map(([label,bg,to,color],i) =>
  `<button set="theme:${i}" bg="${bg}" to="${to}" color="${color}" padding="10" radius="14">${label}</button>`).join('');
const previews = themes.map(([label,bg,to,color],i) =>
  `<column show="theme:${i}" gap="8"><row bg="${bg}" to="${to}" color="${color}" padding="16" radius="24" gap="14">${sheep}<column gap="4"><text weight="700">${label}  ✧</text><text>我给你留了块小饼干，星形的那块。</text></column></row><button copy="${to}">复制色号</button></column>`).join('');
const block = body => '\n\n```asterium-ui\n' + body + '\n```\n\n';
export const hybridReply = '给你挑了六套颜色。选一个，看看小羊穿上是什么样子。' +
  block('<grid width="490" cols="2" gap="10">' + choices + '</grid>') +
  '小羊在这里等你呢。' + block(previews) + '我喜欢 `ui:<text bg="#e4edff" color="#345388" padding="4" radius="6">雾蓝来信</text>`，像清晨刚亮的天。';
