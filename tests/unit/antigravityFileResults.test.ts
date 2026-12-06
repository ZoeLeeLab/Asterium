// @vitest-environment node
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AntigravityFileResults } from '../../src/main/adapters/AntigravityFileResults';
import { AntigravityNativeEvents } from '../../src/main/adapters/AntigravityNativeEvents';
import { testRm } from '../helpers/autoTest.mjs';

let root: string, cwd: string;
beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'agy-results-')); cwd = path.join(root, 'workspace'); await mkdir(cwd); await writeFile(path.join(cwd, 'result.txt'), 'synthetic result'); });
afterEach(async () => { await testRm(root, { recursive: true, force: true }); });
async function results(mapper: AntigravityFileResults) { const output = []; for await (const event of mapper.finish()) output.push(event); return output; }
it('registers a successful diff once and retains partial diff details through completion', async () => {
  const mapper = new AntigravityFileResults(cwd), tools = new AntigravityNativeEvents();
  const target = path.join(cwd, 'result.txt');
  const reported = process.platform === 'win32' ? '/' + target.replaceAll('\\', '/') : target;
  const update = { sessionUpdate: 'tool_call', toolCallId: 'fixture-tool', kind: 'edit', content: [{ type: 'diff', path: reported, oldText: null, newText: 'synthetic result' }] };
  mapper.update(update); tools.update(update);
  const finish = { sessionUpdate: 'tool_call_update', toolCallId: 'fixture-tool', status: 'completed' };
  mapper.update(finish);
  expect(tools.update(finish)[0]).toMatchObject({ type: 'tool.completed', detail: expect.stringContaining('+synthetic result') });
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '[Result](result.txt)' } });
  expect(await results(mapper)).toMatchObject([{ type: 'file.produced', name: 'result.txt', changeKind: 'create', toolCallId: 'fixture-tool' }]);
});
it('ignores mere read locations and failed/denied tool changes', async () => {
  const mapper = new AntigravityFileResults(cwd);
  mapper.update({ sessionUpdate: 'tool_call', toolCallId: 'read', status: 'completed', kind: 'read', locations: [{ path: path.join(cwd, 'result.txt') }] });
  mapper.update({ sessionUpdate: 'tool_call', toolCallId: 'edit', status: 'failed', content: [{ type: 'diff', path: path.join(cwd, 'result.txt'), newText: 'not applied' }] });
  expect(await results(mapper)).toEqual([]);
});
it('does not scan unavailable directories when a plain reply has no file results', async () => {
  const mapper = new AntigravityFileResults(path.join(root, 'removed-workspace'), [], [path.join(root, 'removed-extra')]);
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Synthetic plain reply without file links.' } });
  expect(await results(mapper)).toEqual([]);
});
it('keeps valid results when an additional directory disappears and rejects only its missing file', async () => {
  const extra = path.join(root, 'removed-extra');
  await mkdir(extra); await testRm(extra, { recursive: true });
  const mapper = new AntigravityFileResults(cwd, [], [extra]);
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `[Valid](result.txt) [Missing](<${pathToFileURL(path.join(extra, 'missing.txt')).href}>)` } });
  const output = await results(mapper);
  expect(output.filter(event => event.type === 'file.produced')).toMatchObject([{ name: 'result.txt' }]);
  expect(output.filter(event => event.type === 'tool.completed')).toMatchObject([{ outcome: 'failure', summary: '文件无法加入文件区' }]);
});
it('accepts files only from explicitly authorized extra roots and still rejects unrelated roots', async () => {
  const extra = path.join(root, 'extra'); await mkdir(extra); await writeFile(path.join(extra, 'extra.txt'), 'synthetic extra result');
  const mapper = new AntigravityFileResults(cwd, [], [extra]);
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'resource_link', uri: pathToFileURL(path.join(extra, 'extra.txt')).href } });
  expect(await results(mapper)).toMatchObject([{ type: 'file.produced', name: 'extra.txt' }]);
  const blocked = new AntigravityFileResults(cwd);
  blocked.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'resource_link', uri: pathToFileURL(path.join(extra, 'extra.txt')).href } });
  expect((await results(blocked)).some(event => event.type === 'file.produced')).toBe(false);
});
it('accepts explicit ACP resources and split Markdown links without remote fetching', async () => {
  const mapper = new AntigravityFileResults(cwd);
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '[Result](' } });
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'result.txt) [Remote](https://example.com/result)' } });
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'resource_link', uri: pathToFileURL(path.join(cwd, 'result.txt')).href } });
  expect(await results(mapper)).toMatchObject([{ type: 'file.produced', name: 'result.txt' }]);
});
it('rejects traversal, protected data, missing files and directory links; follows canonical scope', async () => {
  await writeFile(path.join(root, 'outside.txt'), 'not authorized');
  const protectedDirectory = path.join(cwd, 'protected'); await mkdir(protectedDirectory);
  await writeFile(path.join(protectedDirectory, 'private.txt'), 'not authorized');
  await symlink(root, path.join(cwd, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  const mapper = new AntigravityFileResults(cwd, [protectedDirectory]);
  mapper.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '[A](../outside.txt) [B](protected/private.txt) [C](missing.zip) [D](.) [E](escape/outside.txt)' } });
  const output = await results(mapper);
  expect(output.filter(event => event.type === 'file.produced')).toEqual([]);
  expect(output.filter(event => event.type === 'tool.completed')).toHaveLength(5);
});
