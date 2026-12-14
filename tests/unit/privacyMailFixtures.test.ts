// @vitest-environment node
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { afterEach, expect, it } from 'vitest';
import { testRm as rm } from '../helpers/autoTest.mjs';

const run = promisify(execFile),
  dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});
it('keeps fixed provider fixtures forbidden in release materials even inside a tests-named folder', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'asterium-privacy-mail-'));
  dirs.push(dir);
  await mkdir(path.join(dir, 'tests'));
  await writeFile(
    path.join(dir, 'tests', 'example.md'),
    ['fixture-qq-mail@qq.com', 'fixture-163-mail@163.com'].join('\n'),
  );
  await expect(run(process.execPath, ['scripts/check-privacy.mjs', '--materials', dir])).rejects.toMatchObject({
    stderr: expect.stringContaining('account-email'),
  });
});
it('rejects any unlisted provider account while accepting the documented public mail portal', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'asterium-privacy-mail-'));
  dirs.push(dir);
  await writeFile(path.join(dir, 'guide.md'), 'https://mail.qq.com/\nhttps://mail.163.com/');
  expect((await run(process.execPath, ['scripts/check-privacy.mjs', '--materials', dir])).stdout).toContain(
    '0 findings',
  );
  await writeFile(path.join(dir, 'guide.md'), ['nonfixture-account', 'qq.com'].join('@'));
  await expect(run(process.execPath, ['scripts/check-privacy.mjs', '--materials', dir])).rejects.toMatchObject({
    stderr: expect.stringContaining('account-email'),
  });
});
