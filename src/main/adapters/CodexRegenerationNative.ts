import type { SendMessageCommand } from '../../shared/agentProtocol';
import { visibleNativeUserText } from '../../shared/codexHistory';
import type { NativeHistoryHiddenInputs } from '../conversation/NativeHistoryVisibility';
import { CodexAppServerClient, type CodexAppServerTransport } from './codexAppServerProtocol';

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
const inputs = new WeakMap<SendMessageCommand, RecordValue[]>();
export function setCodexRegenerationInput(command: SendMessageCommand, input: RecordValue[]) { inputs.set(command, input); }
export function codexRegenerationInput(command: SendMessageCommand) { return inputs.get(command); }

export interface CodexForkRequest {
  executable: string; cwd: string; workspaceRoots: string[]; threadId: string; turnId: string;
  replacementText?: string;
  hidden?: NativeHistoryHiddenInputs;
}
export interface CodexForkResult { threadId: string; input: RecordValue[] }

/** Uses native history and fork APIs. Never truncates the source thread. */
export async function forkCodexForRegeneration(request: CodexForkRequest,
  create: (executable: string, cwd: string) => CodexAppServerTransport = (exe, cwd) => new CodexAppServerClient(exe, cwd),
): Promise<CodexForkResult> {
  const client = create(request.executable, request.cwd);
  const deadline = setTimeout(() => { void client.close(); }, 30_000);
  try {
    await client.start();
    const read = nativeTurns(client, request.threadId);
    let target: RecordValue | undefined, previous: RecordValue | undefined;
    for await (const turn of read) {
      const user = userItems(turn).filter(item => !request.hidden?.userMessageIds.has(String(item.id)));
      if (!target) {
        if (!user.length || request.hidden?.turnIds.has(String(turn.id))) continue;
        if (turn.id !== request.turnId || turn.status === 'inProgress') throw new Error('CODEX_REGENERATION_TURN_CHANGED');
        target = turn;
      } else { previous = turn; break; }
    }
    if (!target) throw new Error('CODEX_REGENERATION_TURN_UNAVAILABLE');
    const input = originalInput(target, request.replacementText);
    const forkParams = { threadId: request.threadId, cwd: request.cwd,
      runtimeWorkspaceRoots: request.workspaceRoots, excludeTurns: true };
    let forked: { thread?: { id?: unknown } };
    try {
      forked = await client.request('thread/fork', { ...forkParams,
        ...(previous ? { lastTurnId: previous.id } : { beforeTurnId: target.id }),
      });
    } catch (error) {
      if (previous || !unsupported(error)) throw error;
      forked = await client.request('thread/fork', { ...forkParams, lastTurnId: target.id });
    }
    const threadId = forked.thread?.id;
    if (typeof threadId !== 'string' || !threadId || threadId === request.threadId) throw new Error('CODEX_REGENERATION_FORK_INVALID');
    if (!previous) {
      // Newer servers support the native before-turn boundary. Like the native
      // client, an empty prefix reloads current configuration; session-only
      // instruction overrides are not guaranteed to survive. Older servers
      // ignore/reject the field and expose rollback instead. Never trim source.
      const retained: RecordValue[] = [];
      for await (const turn of nativeTurns(client, threadId)) retained.push(turn);
      if (retained.length) {
        if (retained.at(-1)?.id !== target.id) throw new Error('CODEX_REGENERATION_BOUNDARY_UNCONFIRMED');
        await client.request('thread/rollback', { threadId, numTurns: retained.length });
      }
    }
    // Confirm that no original reply survived the boundary before a model runs.
    const newest = await nativeTurns(client, threadId).next();
    if (previous ? newest.done || newest.value.id !== previous.id : !newest.done) throw new Error('CODEX_REGENERATION_BOUNDARY_UNCONFIRMED');
    return { threadId, input };
  } finally { clearTimeout(deadline); await client.close().catch(() => undefined); }
}

async function* nativeTurns(client: CodexAppServerTransport, threadId: string): AsyncGenerator<RecordValue> {
  let cursor: string | undefined;
  const seen = new Set<string>();
  for (let page = 0; page < 20; page++) {
    let result: { data?: unknown; nextCursor?: unknown };
    try { result = await client.request('thread/turns/list', { threadId, sortDirection: 'desc', limit: 50, itemsView: 'full', ...(cursor ? { cursor } : {}) }); }
    catch (error) {
      if (cursor || !unsupported(error)) throw error;
      const legacy = await client.request<{ thread?: { id?: unknown; turns?: unknown } }>('thread/read', { threadId, includeTurns: true });
      if (legacy.thread?.id !== threadId || !Array.isArray(legacy.thread.turns)) throw new Error('CODEX_REGENERATION_HISTORY_INVALID', { cause: error });
      for (const value of [...legacy.thread.turns].reverse()) { const turn = record(value); if (!turn || typeof turn.id !== 'string') throw new Error('CODEX_REGENERATION_HISTORY_INVALID', { cause: error }); yield turn; }
      return;
    }
    if (!Array.isArray(result.data)) throw new Error('CODEX_REGENERATION_HISTORY_INVALID');
    for (const value of result.data) { const turn = record(value); if (!turn || typeof turn.id !== 'string') throw new Error('CODEX_REGENERATION_HISTORY_INVALID'); yield turn; }
    if (!result.nextCursor) return;
    if (typeof result.nextCursor !== 'string' || seen.has(result.nextCursor)) throw new Error('CODEX_REGENERATION_HISTORY_INVALID');
    cursor = result.nextCursor; seen.add(cursor);
  }
  throw new Error('CODEX_REGENERATION_HISTORY_LIMIT');
}

function userItems(turn: RecordValue) {
  return (Array.isArray(turn.items) ? turn.items : []).flatMap(value => { const item = record(value); return item?.type === 'userMessage' ? [item] : []; });
}
function originalInput(turn: RecordValue, replacementText?: string): RecordValue[] {
  const users = userItems(turn);
  if (users.length !== 1 || !Array.isArray(users[0].content)) throw new Error('CODEX_REGENERATION_INPUT_UNAVAILABLE');
  const input = users[0].content.map(value => {
    const item = record(value);
    if (!item || !['text', 'image', 'localImage', 'skill', 'mention'].includes(String(item.type))) throw new Error('CODEX_REGENERATION_INPUT_UNSUPPORTED');
    return structuredClone(item);
  });
  if (replacementText !== undefined) {
    const texts = input.filter(item => item.type === 'text');
    if (texts.length !== 1 || typeof texts[0].text !== 'string') throw new Error('CODEX_REGENERATION_EDIT_UNSUPPORTED');
    const visible = visibleNativeUserText(texts[0].text), index = texts[0].text.lastIndexOf(visible);
    if (!visible.trim() || index < 0) throw new Error('CODEX_REGENERATION_EDIT_UNSUPPORTED');
    texts[0].text = texts[0].text.slice(0, index) + replacementText + texts[0].text.slice(index + visible.length);
    // Offsets refer to the old text and cannot be retained after editing.
    if ('text_elements' in texts[0]) texts[0].text_elements = [];
    if ('textElements' in texts[0]) texts[0].textElements = [];
  }
  return input;
}
function unsupported(error: unknown) { return error instanceof Error && /method not found|unknown (request|method|variant)|unsupported|does not support/i.test(error.message); }
