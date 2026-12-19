import { testRm as rm } from '../helpers/autoTest.mjs';
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readClaudeSessionFile } from '../../src/main/adapters/claudeSessionFile';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('Claude session import', () => {
  it('extracts and verifies the session ID and original working directory', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-claude-session-'));
    directories.push(root);
    const projects = path.join(root, 'projects');
    const workspace = path.join(root, 'workspace');
    const project = path.join(projects, 'K--workspace');
    await mkdir(project, { recursive: true });
    await mkdir(workspace);
    const sessionId = '00000001-0000-4000-8000-000000000001';
    const sessionFile = path.join(project, `${sessionId}.jsonl`);
    await writeFile(sessionFile, [
      JSON.stringify({ type: 'queue-operation', sessionId }),
      JSON.stringify({ type: 'user', sessionId, cwd: workspace }),
    ].join('\n'));

    await expect(readClaudeSessionFile(sessionFile, projects)).resolves.toEqual({
      sessionId,
      sessionFilePath: await realpath(sessionFile),
      workingDirectory: await realpath(workspace),
    });
  });

  it('rejects a JSONL file outside the Claude projects root', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-claude-session-outside-'));
    directories.push(root);
    const projects = path.join(root, 'projects');
    await mkdir(projects);
    const outside = path.join(root, '00000001-0000-4000-8000-000000000001.jsonl');
    await writeFile(outside, '{}');
    await expect(readClaudeSessionFile(outside, projects)).rejects.toThrow('INVALID_CLAUDE_SESSION_FILE');
  });

  it('imports the latest native CWD even when its original directory no longer exists', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-claude-session-cwd-'));
    directories.push(root);
    const projects = path.join(root, 'projects'), workspace = path.join(root, 'current');
    await mkdir(projects); await mkdir(workspace);
    const sessionId = '00000001-0000-4000-8000-000000000001';
    const sessionFile = path.join(projects, `${sessionId}.jsonl`);
    await writeFile(sessionFile, [
      JSON.stringify({ sessionId, cwd: path.join(root, 'missing-original') }),
      JSON.stringify({ sessionId, content: 'synthetic long history '.repeat(80_000) }),
      JSON.stringify({ sessionId, cwd: workspace }),
      JSON.stringify({ type: 'summary', summary: '合成摘要', content: 'x'.repeat(70_000) }),
    ].join('\n'));
    await expect(readClaudeSessionFile(sessionFile, projects)).resolves.toMatchObject({ sessionId, workingDirectory: await realpath(workspace) });
    await writeFile(sessionFile, '\n{"sessionId":', { flag: 'a' });
    await expect(readClaudeSessionFile(sessionFile, projects)).rejects.toThrow('CLAUDE_SESSION_CHANGED');
  });

  it.each(['other-session', 'relative-cwd', 'oversized-record'])('does not silently fall back to an old CWD for %s', async kind => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'asterium-claude-session-invalid-')); directories.push(root);
    const projects = path.join(root, 'projects'); await mkdir(projects);
    const sessionId = '00000001-0000-4000-8000-000000000001', sessionFile = path.join(projects, `${sessionId}.jsonl`);
    await writeFile(sessionFile, JSON.stringify({ sessionId, cwd: root }) + '\n' + JSON.stringify({
      sessionId: kind === 'other-session' ? '00000002-0000-4000-8000-000000000002' : sessionId,
      cwd: kind === 'relative-cwd' ? './relative' : projects,
      ...(kind === 'oversized-record' ? { text: 'x'.repeat(4 * 1024 * 1024) } : {}),
    }));
    await expect(readClaudeSessionFile(sessionFile, projects)).rejects.toThrow(kind === 'oversized-record' ? 'TOO_LARGE' : 'INVALID_CLAUDE_SESSION_FILE');
  });
});
