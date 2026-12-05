// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { ExternalThreadAdapter } from '../../src/main/adapters/ExternalThreadAdapter';
import { OperitClient } from '../../src/main/adapters/OperitClient';
import { AGENT_PROTOCOL_VERSION, type SendMessageCommand } from '../../src/shared/agentProtocol';

const threadId = '00000000-0000-7000-8000-000000000005';
const command: SendMessageCommand = {
  protocolVersion: AGENT_PROTOCOL_VERSION, type: 'message.send', commandId: 'operit-fixture', clientMessageId: 'fixture-turn',
  conversationId: 'operit-chat', partnerId: 'operit-partner', connectionSource: 'existing_thread', sessionId: threadId,
  content: { type: 'text', text: '继续原对话' },
};

it('reads earlier pages and uses the same authenticated Operit chat for one streamed send', async () => {
  let sends = 0;
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname;
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer fixture-token');
    expect(init?.redirect).toBe('error');
    if (path === '/api/web/chats') return Response.json([{ id: threadId, title: '示例对话' }]);
    if (path === '/api/web/chats/' + threadId + '/messages/stream') {
      sends++;
      expect(JSON.parse(String(init?.body))).toEqual({ message: '继续原对话', attachment_ids: [], return_tool_status: false });
      const done = JSON.stringify({ event: 'assistant_done', chat_id: threadId });
      return new Response('event: assistant_done\r\ndata: ' + done + '\r\n\r\n', { headers: { 'Content-Type': 'text/event-stream' } });
    }
    expect(path).toBe('/api/web/chats/' + threadId + '/messages');
    const message = (id: string, sender: string, content_raw: string, timestamp: number) => ({ id, sender, content_raw, timestamp });
    return url.searchParams.has('before_timestamp') ? Response.json({
      messages: [message('older', 'user', '原来发的文字', 1000)], has_more_before: false,
    }) : Response.json({
      messages: [message('already-there', 'ai', '原对话里的回复', 2000), ...(sends ? [
        message('new-user', 'user', '继续原对话', 3000), message('new-assistant', 'ai', '在原对话继续回复', 4000),
      ] : [])],
      has_more_before: true, next_before_timestamp: 2000,
    });
  });
  const client = new OperitClient('http://127.0.0.1:41999', 'fixture-token', fetcher);
  expect(await client.list()).toEqual([{ id: threadId, title: '示例对话' }]);
  expect((await client.read(threadId)).messages.map(m => m.text)).toEqual(['原来发的文字', '原对话里的回复']);
  const adapter = new ExternalThreadAdapter(client, threadId, 'Operit');
  const events = [];
  for await (const event of adapter.sendMessage(command)) events.push(event);
  expect(sends).toBe(1);
  expect(events).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'text.delta', text: '在原对话继续回复' }),
    expect.objectContaining({ type: 'run.completed', sessionId: threadId }),
  ]));
});

it('rejects a stream for another conversation without replaying the write', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response(
    'data: {"event":"assistant_done","chat_id":"other-chat"}\n\n',
  ));
  const client = new OperitClient('http://127.0.0.1:41999', 'fixture-token', fetcher);
  await expect(client.send(threadId, '继续原对话', new AbortController().signal)).rejects.toThrow('EXTERNAL_THREAD_MISMATCH');
  expect(fetcher).toHaveBeenCalledOnce();
});
