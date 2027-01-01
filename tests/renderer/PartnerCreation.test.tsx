import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TurnTimeline } from '../../src/renderer/components/chat/TurnTimeline';
import { MarkdownContent } from '../../src/renderer/components/chat/MarkdownContent';
import { initialProgress, interact, parseCreation, responseText, validProgress } from '../../src/renderer/components/chat/creation/creationSpec';
import { createTestState } from '../fixtures/applicationState';
import { sendSingleChatMessage } from '../../src/renderer/app/singleChatRuntime';
import type { SendMessageCommand } from '../../src/shared/agentProtocol';
import type { Message } from '../../src/renderer/types/domain';

const game = {
  title: '今晚的花园', scene: 'moon', meters: [{ name: '快乐', value: 85 }],
  buttons: [{ label: '摸摸', say: ['蹭蹭', '摸了 {n} 次'], change: [12] }],
};
const source = '```asterium\n' + JSON.stringify(game) + '\n```';
const base: Message = { id: 'test-reply', authorId: 'fixture-partner', createdAt: '10:00', content: source };
function turn(message: Message, single = true) {
  return <TurnTimeline message={message} partnerName="合成伙伴" creationConversationId={single ? 'synthetic-conversation' : undefined}
    onResolveAuthorization={vi.fn()} onResolveUserInput={vi.fn()} onOpenArtifact={vi.fn()} />;
}

describe('partner creations', () => {
  it.each([
    ['local_codex', 'codex_cli'], ['local_claude', 'claude_code'], ['local_antigravity', 'antigravity_acp'],
  ])('keeps the user message and original thread for %s', async (connectionKind, adapterType) => {
    const state = createTestState();
    const conversation = state.conversations[0];
    conversation.sessionId = 'fixture-session';
    Object.assign(state.partners[0], { connectionKind, adapterType, isPrototype: false, codexRuntimeId: 'fixture-runtime' });
    const sent: SendMessageCommand[] = [];
    const request = connectionKind === 'local_claude' ? '/创作 一只小羊' : '今天好累呀';
    const ok = await sendSingleChatMessage({ state, dispatch: vi.fn(), conversationId: conversation.id, content: request,
      bridge: { agents: { sendLocalCliMessage: async (_adapter, _partnerId, _root, _grants, command) => {
        sent.push(command);
        return { sessionId: 'fixture-session', runId: 'fixture-run' };
      }, sendClaudeMessage: vi.fn(), sendApiMessage: vi.fn(), sendExistingThreadMessage: vi.fn() } },
    });
    expect(ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].sessionId).toBe('fixture-session');
    expect(sent[0].sourceMessage?.content).toBe(request);
    expect(sent[0].content.text).toBe(request);
    expect(sent[0].replyFormat).toBe('asterium');
  });

  it('renders completed assistant blocks among ordinary paragraphs and supports local play without storage', async () => {
    const text = '晚上好\n\n' + source + '\n\n明天见';
    const view = render(turn({ ...base, timeline: [{ id: 'part', kind: 'text', text, sequence: 1 }], isStreaming: true }));
    expect(screen.getByText('正在准备卡片…')).toBeVisible();
    expect(view.container.querySelector('code')).toBeNull();
    view.rerender(turn({ ...base, timeline: [{ id: 'part', kind: 'text', text, sequence: 1 }], runState: 'completed' }));
    await screen.findByText(/进度暂时无法保存/);
    expect(screen.getByText('晚上好')).toBeVisible();
    expect(screen.getByText('明天见')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '摸摸' }));
    expect(screen.getByText('蹭蹭')).toBeVisible();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '97');
    fireEvent.click(screen.getByRole('button', { name: '摸摸' }));
    expect(screen.getByText('摸了 2 次')).toBeVisible();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '100');
    fireEvent.click(screen.getByRole('button', { name: '重新开始' }));
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuenow', '85');
  });

  it('only activates closed fences in single chat assistant replies', () => {
    const view = render(<MarkdownContent>{source}</MarkdownContent>);
    for (const sample of [<MarkdownContent key="user" className="message-content--user">{source}</MarkdownContent>, turn(base, false),
      turn({ ...base, runState: 'cancelled' }), turn({ ...base, content: source.slice(0,-3) }),
      turn({ ...base, content: Array(9).fill(source).join('\n\n') })]) {
      view.rerender(sample);
      expect(view.container.querySelector('pre code')).toBeVisible();
      expect(view.container.querySelector('.partner-creation')).toBeNull();
    }
  });

  it('never runs example HTML, partial replies, non-chat content or cancelled web cards', () => {
    const web = '```asterium-html\n<button>示例</button>\n```';
    const view = render(turn({ ...base, content: web, isStreaming:true }));
    expect(screen.getByText('正在准备卡片…')).toBeVisible();
    for (const sample of [turn({ ...base, content:web }, false), turn({ ...base, content:web, runState:'cancelled' }),
      turn({ ...base, content:web.slice(0,-3) }), turn({ ...base, content:web.replace('asterium-html','html') }),
      <MarkdownContent key="user" creationScope="test" className="message-content--user">{web}</MarkdownContent>]) {
      view.rerender(sample);
      expect(view.container.querySelector('pre code')).toBeVisible();
      expect(view.container.querySelector('iframe,button,.creation-web')).toBeNull();
    }
  });

  it('can mix short notes and columns and keeps HTML literal', async () => {
    const markup = '<img src=x onerror=alert(1)>';
    const blocks = [{ text: markup, shape: 'pill' }, { columns: [{ text: 'A', art: [{ d: 'M0 0L5 4Z', fill: '#ffbb66' }] }, { text: 'B' }] }];
    const view = render(turn({ ...base, content: '```asterium\n' + JSON.stringify({ blocks }) + '\n```' }));
    expect(await screen.findByText(markup)).toBeVisible();
    expect(view.container.querySelectorAll('.creation-columns .creation-note')).toHaveLength(2);
    expect(view.container.querySelector('img,iframe,script')).toBeNull();
    expect(view.container.querySelector('.creation-columns path')).toHaveAttribute('fill', '#ffbb66');
  });

  it('renders top-level columns with four meters and keeps the button changes aligned', async () => {
    const card = {
      scene: 'moon', title: '月球基地', text: '准备出发',
      columns: [{ text: '基地\n补给充足' }, { text: '飞船\n正在充电' }],
      meters: ['水', '食物', '氧气', '电量'].map((name, i) => ({ name, value: [100, 95, 98, 35][i] })),
      buttons: [
        { label: '起飞', say: '出发啦', change: [0, 0, 0, -15] },
        { label: '充电', say: '充电中', change: [0, 0, 0, 40] },
        { label: '补氧', say: '满了', change: [0, 0, 2, 0] },
      ],
    };
    const content = '试试看\n\n```asterium\n' + JSON.stringify(card) + '\n```\n\n再见';
    const view = render(turn({ ...base, content }));
    expect(await screen.findByText('月球基地')).toBeVisible();
    await screen.findByText(/进度暂时无法保存/);
    expect(view.container.querySelectorAll('.creation-columns .creation-note')).toHaveLength(2);
    const values = () => screen.getAllByRole('meter').map(el => Number(el.getAttribute('aria-valuenow')));
    expect(values()).toEqual([100, 95, 98, 35]);
    for (const [i, button] of card.buttons.entries()) {
      fireEvent.click(screen.getByRole('button', { name: button.label }));
      expect(screen.getByText(button.say)).toBeVisible();
      expect(values()).toEqual([100, 95, i === 2 ? 100 : 98, [20, 60, 60][i]]);
    }
  });

  it('counts shorthand columns as one final block with the same strict validation', () => {
    const blocks = [{ text: '开头' }], columns = [{ text: '左' }, { text: '右' }];
    const parse = (value: unknown) => parseCreation(JSON.stringify(value));
    expect(parse({ blocks, columns })?.blocks).toEqual([...blocks, { columns }]);
    expect(parse({ columns })).toEqual(parse({ blocks: [{ columns }] }));
    expect(parse({ blocks: Array(11).fill(blocks[0]), columns })?.blocks).toHaveLength(12);
    for (const invalid of [{ blocks: Array(12).fill(blocks[0]), columns }, { columns: [columns[0]] },
      { columns: [...columns, ...columns] }, { columns: [...columns, { text: 'x', onClick: 'run()' }] },
      { columns, html: 'x' }, { columns, blocks: null }]) expect(parse(invalid)).toBeUndefined();
  });

  it('rejects unsupported markup, CSS, executable actions and oversized payloads', () => {
    for (const card of [{ ...game, html: '<script/>' }, { blocks: [{text: 'a', bg: 'url(x)'}] },
      { title: 'x', buttons: [{ label: 'y', say: 'z', onClick: 'x()' }] }, { title: 'x', art: [{ d: '<svg/>', fill: '#123456' }] },
      { title: 'x', buttons: Array(7).fill(game.buttons[0]) }, { title: 'x', text: 'a'.repeat(17_000) }]) {
      expect(parseCreation(JSON.stringify(card))).toBeUndefined();
    }
    expect(parseCreation('{')).toBeUndefined();
    const card = parseCreation(JSON.stringify({ ...game, buttons: [{label:'跳跃',say:'成功',change:[-100]}] }))!;
    const p = interact(card, initialProgress(card), 0);
    expect(p.values).toEqual([0]);
    expect(validProgress(card, p)).toBe(true);
    expect(validProgress(card, { ...p, last: 4 })).toBe(false);
    expect(responseText(card,p)).toEqual('成功');
  });
});
