// @vitest-environment node
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { AntigravityInstallation } from '../../src/main/runtime/AntigravityInstallation';
import { testRm } from '../helpers/autoTest.mjs';

const fixture = vi.hoisted(() => ({ execute: vi.fn(async (_file: string, args: string[]) => ({
  stdout: args[0] === '--version' ? '1.5.24' : 'Agent Client Protocol (ACP) stdio server', stderr: '',
})) }));
vi.mock('node:child_process', async () => {
  const { promisify } = await import('node:util');
  return { execFile: Object.assign(() => undefined, { [promisify.custom]: fixture.execute }) };
});

let root: string | undefined;
afterEach(async () => { fixture.execute.mockClear(); if (root) await testRm(root, { recursive: true, force: true }); });

it('uses the same native login command after selecting and detecting the official CLI', async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'asterium-agy-native-login-'));
  const executable = path.join(root, process.platform === 'win32' ? 'agy.exe' : 'agy');
  await writeFile(executable, 'synthetic executable; inspection is mocked');
  const appData = path.join(root, 'asterium-profile');
  const installation = new AntigravityInstallation(() => appData, async () => undefined);
  for (const result of [await installation.choose(executable), await installation.detect()]) {
    expect(result).toMatchObject({ installed: true, version: '1.5.24', executableLabel: await realpath(executable) });
    expect(result.loginCommand).toContain(' acp --login');
    expect(result.loginCommand).not.toContain('--gemini-dir');
    expect(result.loginCommand).not.toContain(appData);
  }
  expect(fixture.execute.mock.calls.map(call => call[1])).toEqual([
    ['--version'], ['acp', '--help'], ['--version'], ['acp', '--help'],
  ]);
});
