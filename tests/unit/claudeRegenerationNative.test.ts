// @vitest-environment node
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { prepareClaudeRegeneration, assertClaudeRegenerationUnchanged } from '../../src/main/adapters/ClaudeRegenerationNative';
import { testRm } from '../helpers/autoTest.mjs';

const sessionId = '00000001-0000-4000-8000-000000000001', userId = '00000002-0000-4000-8000-000000000002', parent = '00000003-0000-4000-8000-000000000003';
const encode = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
async function fixture(run: (f: { root: string; file: string; rows: Record<string, unknown>[]; prepare: (extra?: Parameters<typeof prepareClaudeRegeneration>[0]) => ReturnType<typeof prepareClaudeRegeneration> }) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-claude-regeneration-')); await mkdir(path.join(root, 'project'));
  const file = path.join(root, 'project', sessionId + '.jsonl');
  const rows = [{ type: 'attachment', uuid: parent }, { type: 'user', uuid: userId, parentUuid: parent, message: { role: 'user', content: '原问题' } },
    { type: 'assistant', uuid: 'fixture-answer', message: { content: [{ type: 'text', text: '原回复' }] } }];
  await writeFile(file, encode(rows));
  try { await run({ root, file, rows, prepare: extra => prepareClaudeRegeneration({ sessionId, projectsRoot: root, expectedText: '原问题', expectedReply: '原回复', ...extra }) }); }
  finally { await testRm(root, { recursive: true, force: true }); }
}
it('uses the last native predecessor and never rewrites the source', async () => {
  await fixture(async f => { const before = await readFile(f.file); const plan = await f.prepare(); expect(plan).toMatchObject({ sourceSessionId: sessionId, beforeId: parent, userId, prompt: '原问题' });
    await assertClaudeRegenerationUnchanged(plan); expect(await readFile(f.file)).toEqual(before); });
});
it('preserves quotes, attachment paths and native images when only the question is edited', async () => {
  await fixture(async f => { const text = '[引用内容 · 合成引用]\n引用原文\n\n[用户本轮消息]\n原问题\n\n[用户附件 · 不可变历史快照]\nfixture.zip';
    f.rows[1].message = { content: [{ type: 'text', text }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'fixture-only' } }] };
    await writeFile(f.file, encode(f.rows)); const plan = await f.prepare({ sessionId, expectedText: '原问题', replacementText: '新问题' });
    expect(plan.prompt).toEqual([{ type: 'text', text: text.replace('原问题', '新问题') }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'fixture-only' } }]); });
});
it('identifies the first turn as an empty native starting point without copying history', async () => {
  await fixture(async f => { f.rows[1].parentUuid = null as never; await writeFile(f.file, encode(f.rows.slice(1)));
    const plan = await f.prepare(); expect(plan.beforeId).toBeUndefined(); expect(plan.prompt).toBe('原问题'); });
});
it('refuses a changed user, changed reply, malformed input or missing native predecessor', async () => {
  await fixture(async f => {
    await expect(f.prepare({ sessionId, expectedText: '旧问题' })).rejects.toThrow('TURN_CHANGED');
    await expect(f.prepare({ sessionId, expectedText: '原问题', expectedReply: '其他回复' })).rejects.toThrow('TURN_CHANGED');
    await writeFile(f.file, encode(f.rows.slice(1))); await expect(f.prepare()).rejects.toThrow('HISTORY_LIMIT');
  });
});
it('does not mistake native tool results for a new human turn and notices later source writes', async () => {
  await fixture(async f => { f.rows.splice(2, 0, { type: 'user', uuid: 'fixture-tool', message: { content: [{ type: 'tool_result', tool_use_id: 'fixture', content: 'private-native-context' }] } });
    await writeFile(f.file, encode(f.rows)); const plan = await f.prepare(); await writeFile(f.file, encode([...f.rows, { type: 'cost-state' }]));
    await expect(assertClaudeRegenerationUnchanged(plan)).rejects.toThrow('TURN_CHANGED'); });
});
it('rejects sources outside the native root, ambiguous native IDs and excessive records', async () => {
  await fixture(async f => { await expect(f.prepare({ sessionId, expectedText: '原问题', sessionFilePath: path.join(f.root, '..', sessionId + '.jsonl') })).rejects.toThrow();
    await mkdir(path.join(f.root, 'other-project')); await writeFile(path.join(f.root, 'other-project', sessionId + '.jsonl'), encode(f.rows));
    await expect(f.prepare()).rejects.toThrow('SOURCE_UNAVAILABLE');
    await writeFile(f.file, encode([{ type: 'tool', text: 'x'.repeat(4 * 1024 * 1024) }, ...f.rows]));
    await expect(f.prepare({ sessionId, expectedText: '原问题', sessionFilePath: f.file })).rejects.toThrow('HISTORY_LIMIT'); });
});
