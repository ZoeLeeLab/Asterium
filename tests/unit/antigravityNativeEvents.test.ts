import { describe, expect, it } from 'vitest';
import { AntigravityNativeEvents } from '../../src/main/adapters/AntigravityNativeEvents';
import { AntigravityTurnStream } from '../../src/main/adapters/AntigravityTurnStream';

describe('native ACP tool display', () => {
  it('coalesces plan updates but flushes a user question immediately in order', async () => {
    const stream = new AntigravityTurnStream(() => { throw Error('overflow'); });
    for (let i = 0; i < 5000; i++) stream.control({ type: 'plan.updated', status: 'executing', explanation: `synthetic ${i}` });
    stream.control({ type: 'user_input.requested', requestId: 'fixture-form', questions: [{ id: 'q', prompt: 'Choose a synthetic strategy' }] });
    const { chunks } = await stream.read();
    expect(chunks).toMatchObject([{ kind: 'event', event: { type: 'plan.updated', explanation: 'synthetic 4999' } }, { kind: 'event', event: { type: 'user_input.requested' } }]);
    stream.dispose();
  });
  it('handles partial updates and terminal failures without repeating completed tools', () => {
    const mapper = new AntigravityNativeEvents();
    expect(mapper.update({ sessionUpdate: 'tool_call', toolCallId: 'tool', title: 'Fixture MCP', kind: 'other', status: 'pending' })).toMatchObject([{ type: 'tool.started', toolCallId: 'tool' }]);
    expect(mapper.update({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', status: 'in_progress' })).toMatchObject([{ type: 'tool.progress' }]);
    expect(mapper.update({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', status: 'failed' })).toMatchObject([{ type: 'tool.completed', outcome: 'failure', summary: 'Fixture MCP' }]);
    expect(mapper.update({ sessionUpdate: 'tool_call_update', toolCallId: 'tool', status: 'completed' })).toEqual([]);
  });

  it('coalesces high-frequency progress but flushes approval and completion without delaying them', async () => {
    const stream = new AntigravityTurnStream(() => { throw new Error('overflow'); });
    stream.push('text', 'before');
    for (let i = 0; i < 5000; i++) stream.control({ type: 'tool.progress', toolCallId: 'tool', summary: `step ${i}` });
    stream.control({ type: 'authorization.requested', authorizationId: 'auth', action: 'run_command', risk: 'high', summary: 'confirm', targets: [] });
    const { chunks } = await stream.read();
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toMatchObject({ kind: 'text', text: 'before' });
    expect(chunks[1]).toMatchObject({ kind: 'event', event: { summary: 'step 4999' } });
    expect(chunks[2]).toMatchObject({ kind: 'event', event: { type: 'authorization.requested' } });
    stream.dispose();
  });
});
