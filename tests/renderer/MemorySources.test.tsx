import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemorySources } from '../../src/renderer/components/memory/MemorySources';
import { sourceTime } from '../../src/renderer/components/memory/memorySourcePresentation';
import type { MemoryRecord, MemorySourceReadResult } from '../../src/shared/memoryArchive';

const record: MemoryRecord = { schemaVersion: 1, memoryId: 'fixture-memory', partnerId: 'fixture-partner', type: 'stable_fact', status: 'active',
  body: '合成记忆', weight: 3, tags: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', comments: [],
  sources: [0, 1].map(index => ({ kind: 'single_chat', conversationId: 'fixture-chat', messageId: `qq-user:${index}-${'a'.repeat(160)}`,
    frozenExcerpt: { capturedAt: '2026-01-01T00:00:00.000Z', messages: [{ messageId: 'source', authorType: 'user', authorId: 'user',
      content: `保存的原文 ${index}`, createdAt: '10:05', contentHash: 'hash', offset: 0 }] } })) };
afterEach(() => { window.asteriumMemory = undefined; });

describe('memory source presentation', () => {
  it('uses frozen excerpts without eager reads and does not invent dates', () => {
    const readSource = vi.fn(); window.asteriumMemory = { readSource } as never;
    render(<MemoryRouter><MemorySources record={record} conversations={[]} groupChats={[]} projects={[]} /></MemoryRouter>);
    expect(screen.getByText('记忆来源 · 2 条')).toBeInTheDocument();
    expect(screen.getByText('保存的原文 0')).toBeInTheDocument();
    expect(readSource).not.toHaveBeenCalled();
    expect(sourceTime('10:05')).toBe('10:05'); expect(sourceTime('not-a-time')).toBe('时间未记录');
  });

  it('ignores an older result when the user selects a different source', async () => {
    const pending: Array<(result: Array<{ index: number; result: MemorySourceReadResult }>) => void> = [];
    window.asteriumMemory = { readSource: vi.fn(() => new Promise(resolve => pending.push(resolve))) } as never;
    render(<MemoryRouter><MemorySources record={record} conversations={[]} groupChats={[]} projects={[]} /></MemoryRouter>);
    fireEvent.click(screen.getAllByRole('button', { name: '查看上下文' })[0]);
    fireEvent.click(screen.getByRole('button', { name: '查看上下文' }));
    await act(async () => pending[1]([{ index: 1, result: { state: 'frozen', reason: 'source_access_denied', source: record.sources[1], messages: [] } }]));
    expect(screen.getByText('当前无法访问原消息，以下显示保存的摘录')).toBeInTheDocument();
    await act(async () => pending[0]([{ index: 0, result: { state: 'live', source: record.sources[0], messages: [] } }]));
    expect(screen.queryByText('原消息仍在，内容一致')).not.toBeInTheDocument();
    expect(screen.queryByText(/原消息已删除/)).not.toBeInTheDocument();
  });
});
