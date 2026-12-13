import assert from 'node:assert/strict';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import electronPath from 'electron';
import { build } from 'vite';
import { autoTestOutput, autoTestEvidence, runAutoTest, spawnTestProcess } from './helpers/autoTest.mjs';

// Compile current Main/Preload; execute the queue worker inside Electron's embedded Node.
// No application profile, native model, account, installer or copied Electron runtime is used.
await runAutoTest(async () => {
  const output = autoTestOutput(); await mkdir(output, { recursive: true });
  const external = ['electron', ...builtinModules, /^node:/];
  for (const [entry, name] of [['src/main/main.ts', 'main.cjs'], ['src/preload/preload.ts', 'preload.cjs'], ['src/main/studio/GroupBridgeJobStore.ts', 'queue.cjs']]) {
    await build({ configFile: false, logLevel: 'error', cacheDir: autoTestOutput(),
      define: { MAIN_WINDOW_VITE_DEV_SERVER_URL: 'false', MAIN_WINDOW_VITE_NAME: '"main_window"' },
      build: { target: 'node22', outDir: output, emptyOutDir: false, minify: false, lib: { entry: path.resolve(entry), formats: ['cjs'], fileName: () => name }, rollupOptions: { external } },
    });
  }
  const script = path.join(output, 'check.cjs');
  await writeFile(script, `
    const assert = require('node:assert/strict');
    const {GroupBridgeJobStore} = require('./queue.cjs');
    const store = new GroupBridgeJobStore(require('node:path').join(__dirname, 'synthetic-jobs.sqlite'));
    (async () => {
      try {
        await store.put({jobId:'fixture-job',connectionId:'fixture-connection',roomId:'fixture-room',sessionKey:'fixture-group-session',state:'queued',input:'synthetic'});
        assert.equal((await store.get('fixture-job')).state,'queued');
        await store.bindSession('fixture-group-session','fixture-native');
        assert.equal(await store.session('fixture-group-session'),'fixture-native');
        await store.change('fixture-job',{state:'accepted'}); await store.recover();
        assert.equal((await store.get('fixture-job')).state,'unknown');
        await store.purgeRoom('fixture-room');
        assert.equal(await store.get('fixture-job'),undefined);
        assert.equal(await store.session('fixture-group-session'),undefined);
        console.log(JSON.stringify({status:'passed',electron:process.versions.electron,node:process.versions.node,sqlite:process.versions.sqlite}));
      } finally { await store.dispose(); }
    })().catch(() => { console.error('GROUP_BRIDGE_ELECTRON_WORKER_FAILED'); process.exitCode=1; });
  `);
  const child = spawnTestProcess(electronPath, [script], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr += value; });
  const code = await new Promise((resolve, reject) => { child.once('close', resolve); child.once('error', reject); });
  const evidence = autoTestEvidence('group-bridge-electron-worker');
  await writeFile(path.join(evidence, 'output.json'), JSON.stringify({ exitCode: code, stdout, stderr }, null, 2));
  assert.equal(code, 0, stderr);
  assert.match(stdout, /"status":"passed"/);
  console.log(stdout.trim());
});
