import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

/** Only an explicitly selected empty MCP test config may be temporarily populated. */
export async function withAntigravityFormFixture(nativeData, evidence, body) {
  assert.ok(nativeData && path.isAbsolute(nativeData));
  const file = path.join(nativeData, 'config', 'mcp_config.json');
  const original = await readFile(file);
  const text = original.toString('utf8').trim();
  const config = text ? JSON.parse(text) : {};
  assert.ok(Object.keys(config).every(key => key === 'mcpServers') && Object.keys(config.mcpServers ?? {}).length === 0, 'explicit test MCP config must be empty; do not replace existing tools');
  try {
    await writeFile(file, JSON.stringify({ mcpServers: { synthetic_native_form: { command: process.execPath, args: [path.resolve('tests/fixtures/antigravity-form-mcp.mjs'), path.join(evidence, 'native-mcp-form.jsonl')] } } }));
    return await body();
  } finally { await writeFile(file, original); }
}
