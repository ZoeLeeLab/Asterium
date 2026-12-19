#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- Standalone host MCP entry point. */
'use strict';
const fs = require('node:fs/promises');
const { createInterface } = require('node:readline');

// The same private configuration/key as the running group connector, not a
// second group credential or a second task consumer. No hello/claim endpoints.
async function config() {
  const file = process.env.ASTERIUM_GROUP_BRIDGE_CONFIG;
  const value = file ? JSON.parse(await fs.readFile(file, 'utf8')) : {
    url: process.env.CYBERBOSS_ASTERIUM_GROUP_BRIDGE_URL,
    connectionId: process.env.CYBERBOSS_ASTERIUM_GROUP_BRIDGE_CONNECTION_ID,
    key: process.env.CYBERBOSS_ASTERIUM_GROUP_BRIDGE_KEY,
  };
  if (!value.key && process.env.CYBERBOSS_ASTERIUM_GROUP_BRIDGE_KEY_FILE) value.key = (await fs.readFile(process.env.CYBERBOSS_ASTERIUM_GROUP_BRIDGE_KEY_FILE, 'utf8')).trim();
  const url = new URL(value.url);
  if (url.username || url.password || url.search || url.hash || url.pathname.replace(/\/$/u, '') !== '/group-bridge/v1'
    || !(url.protocol === 'https:' && url.hostname.endsWith('.ts.net') || url.protocol === 'http:' && url.hostname === '127.0.0.1')
    || !/^[A-Za-z0-9_-]{8,120}$/.test(value.connectionId ?? '') || !/^group_[A-Za-z0-9_-]{43}$/.test(value.key ?? '')) throw new Error('GROUP_BRIDGE_QUERY_CONFIG_REQUIRED');
  return { ...value, url: url.href.replace(/\/$/u, '') };
}
const tools = [
  { name: 'asterium_list_rooms', description: 'List the Asterium groups and members authorized for this partner connection. Private chats are not available.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'asterium_read_history', description: 'Read authorized public group history in bounded pages. Copy roomId and membershipGeneration from asterium_list_rooms. Reading does not acknowledge or execute a group task.', inputSchema: { type: 'object', required: ['roomId', 'membershipGeneration'], properties: { roomId: { type: 'string' }, membershipGeneration: { type: 'integer', minimum: 1 }, beforeSeq: { type: 'integer', minimum: 0 }, afterSeq: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1 }, messageId: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, additionalProperties: false } },
];
function reply(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'); }
async function handle(message) {
  if (message?.id === undefined) return;
  const { id, method, params } = message;
  if (method === 'initialize') return reply(id, { protocolVersion: params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'asterium-group-query', version: '1.0.0' } });
  if (method === 'tools/list') return reply(id, { tools });
  if (method === 'ping') return reply(id, {});
  if (method !== 'tools/call') { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }) + '\n'); return; }
  try {
    const list = params?.name === 'asterium_list_rooms';
    if (!list && params?.name !== 'asterium_read_history') throw new Error('GROUP_BRIDGE_QUERY_UNKNOWN_TOOL');
    const args = params.arguments ?? {};
    if (!args || typeof args !== 'object' || Array.isArray(args) || list && Object.keys(args).length) throw new Error('GROUP_BRIDGE_QUERY_INVALID_INPUT');
    const value = await config();
    const response = await fetch(value.url + (list ? '/query/rooms' : '/query/history'), { method: list ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { Authorization: 'Bearer ' + value.key, 'X-Asterium-Connection-Id': value.connectionId, ...(!list ? { 'Content-Type': 'application/json' } : {}) }, ...(!list ? { body: JSON.stringify(args) } : {}) });
    if (Number(response.headers.get('Content-Length')) > 2_097_152) { await response.body?.cancel(); throw new Error('GROUP_BRIDGE_QUERY_RESPONSE_TOO_LARGE'); }
    const reader = response.body?.getReader(); const chunks = []; let size = 0;
    if (reader) try { for (;;) { const next = await reader.read(); if (next.done) break; size += next.value.length; if (size > 2_097_152) { await reader.cancel(); throw new Error('GROUP_BRIDGE_QUERY_RESPONSE_TOO_LARGE'); } chunks.push(next.value); } } finally { reader.releaseLock(); }
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!response.ok) throw new Error(/^(GROUP_BRIDGE|STUDIO|PROJECT)_[A-Z_]+$/.test(result.error ?? '') ? result.error : 'GROUP_BRIDGE_QUERY_FAILED');
    reply(id, { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result });
  } catch (error) {
    const code = /^(GROUP_BRIDGE|STUDIO|PROJECT)_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'GROUP_BRIDGE_QUERY_FAILED';
    reply(id, { content: [{ type: 'text', text: code }], isError: true });
  }
}
createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', line => { try { void handle(JSON.parse(line)); } catch { /* Ignore malformed RPC without exposing configuration. */ } });
