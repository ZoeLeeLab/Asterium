import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TurnTimeline } from '../../src/renderer/components/chat/TurnTimeline';
import { parseLayout } from '../../src/shared/creation/markup';
import type { Message } from '../../src/renderer/types/domain';

const fence = (body:string) => '```asterium-ui\n' + body + '\n```';
const before = '今天是 `ui:<text color="#ac6699">星期五</text>`。\n\n';
const chooser = fence('<row><button set="sky:night">夜空</button><button set="sky:day">清晨</button></row>');
const panel = fence('<box show="sky:night" motion="pop">月亮</box><box show="sky:day" default="day">太阳</box>');
function reply(content: string, extra: Partial<Message> = {}, single = true) {
  return <TurnTimeline creationConversationId={single ? 'fixture' : undefined} partnerName="伙伴"
    message={{id:'answer', authorId:'fixture', content, createdAt:'11:20',...extra}}
    onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()}/>;
}

describe('native reply layout', () => {
  it('interleaves inline decorations, streaming sections and linked controls without mounting a webpage', async () => {
    const body = before + chooser + '\n\n换个颜色\n\n' + panel;
    const view = render(reply(body.slice(0,-3),{isStreaming:true,runState:'running'}));
    const button = await screen.findByRole('button',{name:'夜空'});
    expect(screen.getByText('星期五')).toHaveStyle({color:'#ac6699'});
    expect(screen.queryByText('太阳')).toBeNull();
    fireEvent.click(button);
    view.rerender(reply(body,{isStreaming:true,runState:'running'}));
    expect(await screen.findByText('月亮')).toBeVisible();
    view.rerender(reply(body,{runState:'completed'}));
    expect(screen.getByText('月亮')).toBeVisible();
    expect(view.container.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByText('清晨'));
    expect(screen.getByText('太阳')).toBeVisible();
    expect(screen.queryByText('月亮')).toBeNull();
    fireEvent.click(screen.getByText('夜空'));
    expect(screen.getByText('月亮')).toBeVisible();
    view.rerender(reply(body,{runState:'completed',runId:'regenerated'}));
    expect(screen.getByText('太阳')).toBeVisible();
  });
  it('shares state across timeline segments and stops on cancellation', async () => {
    const timeline: Message['timeline'] = [
      {kind:'text',id:'p1',text:chooser,sequence:1},
      {kind:'status',id:'p2',summary:'已完成回复',state:'success',sequence:2},
      {kind:'text',id:'p3',text:panel,sequence:3},
    ];
    const view = render(reply('',{timeline}));
    await screen.findByText('太阳');
    fireEvent.click(screen.getByText('夜空'));
    expect(screen.getByText('月亮')).toBeVisible();
    view.rerender(reply('',{timeline,runState:'cancelled'}));
    expect(view.container.querySelector('.reply-ui')).toBeNull();
    view.rerender(reply(before + chooser,{},false));
    expect(view.container.querySelector('.reply-ui')).toBeNull();
  });
  it('keeps unrelated labels, examples and code literal, supports local counters and accessible SVG', async () => {
    const body = fence('<column><button add="n:2">再加</button><value name="n"/><meter name="n"/><svg label="一颗星"><circle cx="10" cy="10" r="4"/><line x1="1" y1="2" x2="3" y2="4"/></svg></column>');
    const view = render(reply('```ts\nui:<text>原文</text>\n```\n\n' + body));
    fireEvent.click(await screen.findByText('再加'));
    expect(screen.getByText('2')).toBeVisible();
    expect(screen.getByRole('progressbar')).toHaveAttribute('value','2');
    expect(screen.getByLabelText('一颗星').querySelector('circle')).toBeTruthy();
    expect(screen.getByLabelText('一颗星').querySelector('line')).toHaveAttribute('x2','3');
    expect(view.container.querySelector('pre code')).toHaveTextContent('ui:<text>原文</text>');
    view.rerender(reply(fence('<script>alert(1)</script>')));
    await waitFor(() => expect(screen.getByText(/这段排版没能显示/)).toBeVisible());
    expect(view.container.querySelector('script')).toBeNull();
  });
  it('keeps a conditional meter linked to its own variable and enforces the per-reply limit', async () => {
    const controls = fence('<button toggle="more">详情</button><button add="n:1">增加</button><meter show="more:1" name="n"/>');
    const view = render(reply(controls));
    fireEvent.click(await screen.findByText('增加'));
    expect(screen.queryByRole('progressbar')).toBeNull();
    fireEvent.click(screen.getByText('详情'));
    expect(screen.getByRole('progressbar')).toHaveAttribute('value','1');
    view.rerender(reply((controls + '\n\n').repeat(9)));
    expect(view.container.querySelector('.reply-ui')).toBeNull();
  });
  it.each(['<text style="position:fixed"/>','<box bg="url(https://example.invalid)"/>','<a href="file:///"/>',
    '<box>'.repeat(11)+'</box>'.repeat(11),'<text/>'.repeat(193),'<svg><script/></svg>','<path/>',
    '<button copy="a" toggle="n"/>','<image src="x"/>','<text onclick="send()"/>','<box><text></box>',
    '<svg><path d="url(x)"/></svg>', '<button toggle="n"><button copy="x"/></button>','<text>'+'x'.repeat(32768)])('rejects malformed, executable or excessive markup %#', input => expect(parseLayout(input)).toBeNull());
});
