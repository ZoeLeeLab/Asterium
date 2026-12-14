import assert from 'node:assert/strict';
import { builtinModules, createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'vite';
import { autoTestEvidence, autoTestOutput, runAutoTest } from './helpers/autoTest.mjs';
import { writeFile } from 'node:fs/promises';

await runAutoTest(async () => {
  const output = autoTestOutput(),
    external = ['electron', ...builtinModules, ...builtinModules.map((n) => 'node:' + n)];
  await build({
    configFile: false,
    logLevel: 'error',
    build: {
      outDir: output,
      emptyOutDir: false,
      lib: { entry: 'src/main/mail/MailParserWorker.ts', formats: ['cjs'], fileName: () => 'client.cjs' },
      rollupOptions: { external },
    },
  });
  await build({
    configFile: false,
    logLevel: 'error',
    build: {
      outDir: output,
      emptyOutDir: false,
      lib: { entry: 'src/main/mail/mailParseWorker.ts', formats: ['cjs'], fileName: () => 'mailParseWorker.cjs' },
      rollupOptions: { external },
    },
  });
  const require = createRequire(import.meta.url),
    { MailParserWorker } = require(path.join(output, 'client.cjs'));
  const parser = new MailParserWorker(path.join(output, 'mailParseWorker.cjs'));
  const input = Buffer.from(
    'From: synthetic@example.invalid\r\nContent-Type: text/html; charset=utf-8\r\n\r\n' +
      '<p>合成大邮件</p>'.repeat(25_000),
  );
  let ticks = 0;
  const timer = setInterval(() => ticks++, 5);
  try {
    const result = await parser.parse(input);
    assert.equal(result.text.length, 100_000);
    assert.equal(result.truncated, true);
    assert.ok(ticks > 0);
    await assert.rejects(parser.parse(new Uint8Array(2 * 1024 * 1024 + 1)), /MAIL_TOO_LARGE/);
    await parser.dispose();
    const again = await parser.parse(Buffer.from('Content-Type: text/plain; charset=utf-8\r\n\r\n重新启动合成解析'));
    assert.equal(again.text.trim(), '重新启动合成解析');
    const evidence = autoTestEvidence('mail-worker');
    await writeFile(
      path.join(evidence, 'result.json'),
      JSON.stringify(
        {
          bundledWorker: true,
          nativeModuleDependencies: false,
          characters: result.text.length,
          truncated: true,
          eventLoopTicks: ticks,
          restart: true,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        evidence,
        bundledWorker: true,
        characters: result.text.length,
        eventLoopTicks: ticks,
        restart: true,
      }),
    );
  } finally {
    clearInterval(timer);
    await parser.dispose();
  }
});
