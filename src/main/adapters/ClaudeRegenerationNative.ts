import { open, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import type { SendMessageCommand } from '../../shared/agentProtocol';
import { visibleNativeUserText } from '../../shared/codexHistory';

type Row = Record<string, unknown>;
export type ClaudeNativeInput = string | Row[];
export interface ClaudeRegenerationPlan {
  sourceSessionId: string; sessionFilePath: string; size: number; mtimeMs: number;
  userId: string; beforeId?: string; prompt: ClaudeNativeInput;
}
const plans = new WeakMap<SendMessageCommand, ClaudeRegenerationPlan>();
export function setClaudeRegeneration(command: SendMessageCommand, plan: ClaudeRegenerationPlan) { plans.set(command, plan); }
export function claudeRegeneration(command: SendMessageCommand) { return plans.get(command); }
export async function assertClaudeRegenerationUnchanged(plan: ClaudeRegenerationPlan) {
  const now = await stat(plan.sessionFilePath);
  if (now.size !== plan.size || now.mtimeMs !== plan.mtimeMs) throw new Error('CLAUDE_REGENERATION_TURN_CHANGED');
}
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const row = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
const rootDirectory = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');

/** Public CLI transcript, bounded asynchronous reads on explicit regeneration only. */
export async function prepareClaudeRegeneration(input: { sessionId: string; expectedText: string; replacementText?: string;
  expectedReply?: string; expectedUserId?: string; sessionFilePath?: string; projectsRoot?: string }): Promise<ClaudeRegenerationPlan> {
  if (!uuid(input.sessionId)) throw new Error('CLAUDE_REGENERATION_SESSION_INVALID');
  const root = await realpath(input.projectsRoot ?? rootDirectory());
  const file = await findSession(root, input.sessionId, input.sessionFilePath);
  const handle = await open(file, 'r');
  try {
    const before = await handle.stat(), max = 16 * 1024 * 1024;
    // Fail explicitly rather than synchronously parse an unbounded tool dump.
    const offset = Math.max(0, before.size - max), bytes = Buffer.alloc(Math.min(before.size, max));
    if ((await handle.read(bytes, 0, bytes.length, offset)).bytesRead !== bytes.length) throw new Error('CLAUDE_REGENERATION_TURN_CHANGED');
    const lines = bytes.toString('utf8').split('\n');
    if (offset) lines.shift();
    const rows: Row[] = [];
    for (const line of lines) {
      if (!line.trim()) continue;
      if (Buffer.byteLength(line) > 4 * 1024 * 1024) throw new Error('CLAUDE_REGENERATION_HISTORY_LIMIT');
      const value: unknown = JSON.parse(line);
      if (row(value) && !value.isSidechain) rows.push(value);
    }
    const users = rows.filter(value => value.type === 'user' && !value.isMeta && row(value.message)
      && (typeof value.message.content === 'string' || (Array.isArray(value.message.content)
        && value.message.content.some(block => row(block) && ['text', 'image', 'document'].includes(String(block.type)))
        && !value.message.content.some(block => row(block) && block.type === 'tool_result'))));
    const user = users.at(-1);
    if (!user || !uuid(user.uuid) || !row(user.message)) throw new Error('CLAUDE_REGENERATION_HISTORY_LIMIT');
    const content = user.message.content;
    const original = typeof content === 'string' ? content : Array.isArray(content) ? content.filter(row).filter(block => block.type === 'text').map(block => block.text).join('') : '';
    const reply = rows.slice(rows.indexOf(user) + 1).filter(value => value.type === 'assistant' && row(value.message))
      .flatMap(value => Array.isArray((value.message as Row).content) ? ((value.message as Row).content as unknown[]).filter(row).filter(block => block.type === 'text').map(block => String(block.text ?? '')) : []).join('');
    if (input.expectedUserId ? user.uuid !== input.expectedUserId : visibleNativeUserText(original).trim() !== input.expectedText.trim()
      || !reply.trim() || (input.expectedReply !== undefined && reply.trim() !== input.expectedReply.trim())) throw new Error('CLAUDE_REGENERATION_TURN_CHANGED');
    const parent = user.parentUuid;
    if (parent !== null && !uuid(parent)) throw new Error('CLAUDE_REGENERATION_BOUNDARY_UNAVAILABLE');
    if (parent && !rows.some(value => value.uuid === parent)) throw new Error('CLAUDE_REGENERATION_HISTORY_LIMIT');
    // Compacted history may no longer contain the requested predecessor. The CLI
    // also validates the dropped turn; never rebuild visible text as a fallback.
    let prompt: ClaudeNativeInput;
    if (typeof content === 'string') prompt = content;
    else if (Array.isArray(content) && content.every(value => row(value) && ['text', 'image', 'document'].includes(String(value.type)))) prompt = structuredClone(content) as Row[];
    else throw new Error('CLAUDE_REGENERATION_INPUT_UNSUPPORTED');
    if (input.replacementText !== undefined) {
      const replace = (text: string) => {
        const visible = visibleNativeUserText(text), index = text.lastIndexOf(visible);
        if (!visible.trim() || index < 0) throw new Error('CLAUDE_REGENERATION_EDIT_UNSUPPORTED');
        return text.slice(0, index) + input.replacementText + text.slice(index + visible.length);
      };
      if (typeof prompt === 'string') prompt = replace(prompt);
      else {
        const texts = prompt.filter(value => value.type === 'text');
        if (texts.length !== 1 || typeof texts[0].text !== 'string') throw new Error('CLAUDE_REGENERATION_EDIT_UNSUPPORTED');
        texts[0].text = replace(texts[0].text);
      }
    }
    const plan: ClaudeRegenerationPlan = { sourceSessionId: input.sessionId, sessionFilePath: file, size: before.size,
      mtimeMs: before.mtimeMs, userId: user.uuid, ...(parent ? { beforeId: parent } : {}), prompt };
    await assertClaudeRegenerationUnchanged(plan); return plan;
  } finally { await handle.close(); }
}

async function findSession(root: string, sessionId: string, preferred?: string) {
  const valid = async (file: string) => {
    const resolved = await realpath(file), relative = path.relative(root, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative) || path.basename(resolved) !== sessionId + '.jsonl') throw new Error('CLAUDE_REGENERATION_SOURCE_INVALID');
    return resolved;
  };
  if (preferred && path.basename(preferred) === sessionId + '.jsonl') return valid(preferred);
  const directories = await readdir(root, { withFileTypes: true });
  if (directories.length > 2000) throw new Error('CLAUDE_REGENERATION_HISTORY_LIMIT');
  const matches: string[] = [];
  for (const directory of directories) {
    if (!directory.isDirectory() || directory.isSymbolicLink()) continue;
    const file = path.join(root, directory.name, sessionId + '.jsonl');
    if (await stat(file).then(value => value.isFile(), () => false)) matches.push(await valid(file));
  }
  if (matches.length !== 1) throw new Error('CLAUDE_REGENERATION_SOURCE_UNAVAILABLE');
  return matches[0];
}
