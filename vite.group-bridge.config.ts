import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

export default defineConfig({
  plugins: [{ name: 'group-bridge-licenses', generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'LICENSE-ZOD.txt', source: readFileSync('node_modules/zod/LICENSE', 'utf8') });
    this.emitFile({ type: 'asset', fileName: 'LICENSE-ASTERIUM.txt', source: readFileSync('LICENSE', 'utf8') });
    for (const fileName of ['asterium-group-query.cjs', 'asterium-partner-tools.cjs', 'partner-tools-host.cjs', 'group-bridge-host-control.cjs']) {
      this.emitFile({ type: 'asset', fileName, source: readFileSync('tools/external-partner/' + fileName, 'utf8') });
    }
  } }],
  build: { target: 'node22', outDir: 'out/group-bridge-connector', emptyOutDir: true,
    lib: { entry: 'src/main/studio/groupBridgeConnectorSdk.ts', formats: ['es'], fileName: () => 'group-bridge-connector.mjs' },
    rolldownOptions: { external: [/^node:/] } },
});
