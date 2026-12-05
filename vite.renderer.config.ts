import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const entityDecoder = 'decode-named-character-reference';
const workerEntityDecoder = createRequire(import.meta.url).resolve(entityDecoder);

export default defineConfig(({ command }) => ({
  root: 'src/renderer',
  plugins: [react()],
  // Development workers use the dev server's normal module resolver.
  resolve: command === 'serve' ? { alias: { [entityDecoder]: workerEntityDecoder } } : undefined,
  worker: {
    plugins: () => [{
      name: 'markdown-worker-entity-decoder',
      enforce: 'pre',
      resolveId(source) {
        return source === entityDecoder ? workerEntityDecoder : undefined;
      },
    }],
  },
  build: {
    outDir: '../../.vite/renderer/main_window',
    rollupOptions: {
      input: { main: 'index.html', startup: 'startup.html', notification: 'notification.html', delegationExtraction: 'delegation-extraction.html' },
    },
  },
}));
