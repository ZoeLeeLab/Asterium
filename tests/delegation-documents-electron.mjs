import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createPackage } from '@electron/asar';
import electronPath from 'electron';
import JSZip from 'jszip';
import { build } from 'vite';
import { utils, write } from 'xlsx';
import { autoTestOutput, runAutoTest, spawnTestProcess } from './helpers/autoTest.mjs';

const documentRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const contentTypes = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';

async function office(parts) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypes);
  for (const [name, value] of Object.entries(parts)) zip.file(name, value);
  return await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function pdf(pages) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const text of pages) {
    const stream = text ? `BT /F1 12 Tf 10 100 Td (${text}) Tj ET` : 'q Q';
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let body = '%PDF-1.4\n';
  const offsets = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(body + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

await runAutoTest(async () => {
  const directory = autoTestOutput();
  const appDirectory = path.join(directory, 'app');
  const renderer = path.join(appDirectory, 'renderer');
  await mkdir(appDirectory, { recursive: true });
  await build({ configFile: 'vite.renderer.config.ts', base: './', logLevel: 'error',
    cacheDir: directory, build: { outDir: renderer } });
  await build({ configFile: false, logLevel: 'error', build: {
    outDir: appDirectory, emptyOutDir: false, target: 'node22',
    lib: { entry: path.resolve('src/main/runtime/DelegationDocumentHost.ts'), formats: ['cjs'], fileName: () => 'document-host.cjs' },
    rollupOptions: { external: ['electron'] },
  } });
  await writeFile(path.join(appDirectory, 'package.json'), '{"name":"asterium-document-smoke","main":"main.cjs"}');
  await writeFile(path.join(appDirectory, 'main.cjs'), `
    const { app, BrowserWindow } = require('electron');
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const { createDelegationDocumentHost } = require('./document-host.cjs');
    const folder = process.env.ASTERIUM_DOCUMENT_FIXTURE_DIRECTORY;
    app.setPath('userData', path.join(folder, 'profile'));
    app.setPath('sessionData', path.join(folder, 'profile'));
    app.on('window-all-closed', () => {});
    app.whenReady().then(async () => {
      const extract = createDelegationDocumentHost(window => window.loadFile(path.join(__dirname, 'renderer', 'delegation-extraction.html')));
      const input = JSON.parse(await fs.readFile(path.join(folder, 'documents.json'), 'utf8'));
      const replies = [];
      for (const { format, base64, budget } of input) {
        let reply;
        try {
          const result = await extract(format, Buffer.from(base64, 'base64'), budget, new AbortController().signal);
          reply = { result };
        } catch (error) { reply = { error: error.message }; }
        replies.push({ ...reply, openWindows: BrowserWindow.getAllWindows().length });
      }
      await fs.writeFile(path.join(folder, 'results.json'), JSON.stringify(replies));
      app.quit();
    }).catch(error => { console.error(error); app.exit(1); });
  `);
  const archive = path.join(directory, 'document-fixture.asar');
  await createPackage(appDirectory, archive);
  const word = await office({
    '_rels/.rels': `<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/document.xml': '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>合成第一段</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>',
  });
  const workbook = utils.book_new();
  const first = utils.aoa_to_sheet([['名称', '数量'], ['合成', 3]]);
  utils.sheet_add_aoa(first, [['Outside extraction range']], { origin: 'A501' });
  utils.book_append_sheet(workbook, first, '首表');
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([['Second', 5]]), '次表');
  const slideNamespace = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const slide = content => `<p:sld xmlns:p="${slideNamespace}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${content}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  const deck = await office({
    'ppt/presentation.xml': `<p:presentation xmlns:p="${slideNamespace}" xmlns:r="${documentRelationships}"><p:sldIdLst><p:sldId id="257" r:id="rB"/><p:sldId id="256" r:id="rA"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<Relationships xmlns="${packageRelationships}"><Relationship Id="rA" Type="${documentRelationships}/slide" Target="slides/slide1.xml"/><Relationship Id="rB" Type="${documentRelationships}/slide" Target="slides/slide2.xml"/></Relationships>`,
    'ppt/slides/slide1.xml': slide('文件序号一'),
    'ppt/slides/slide2.xml': slide('演示顺序第一'),
  });
  const inputs = [
    ['pdf', pdf(['First page', '', 'Third page'])], ['pdf', pdf([''])], ['pdf', pdf(['Text exceeds limit']), 8],
    ['docx', word], ['docx', Buffer.from('Broken document')], ['xlsx', write(workbook, { type: 'buffer', bookType: 'xlsx' })],
    ['pptx', deck],
  ].map(([format, bytes, budget = 40_000]) => ({ format, base64: bytes.toString('base64'), budget }));
  await mkdir(path.join(directory, 'profile'));
  await writeFile(path.join(directory, 'documents.json'), JSON.stringify(inputs));
  const env = { ...process.env, ASTERIUM_DOCUMENT_FIXTURE_DIRECTORY: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawnTestProcess(electronPath, [archive, `--user-data-dir=${path.join(directory, 'profile')}`],
    { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4_000); });
  const [code] = await once(child, 'exit', { signal: AbortSignal.timeout(60_000) });
  assert.equal(code, 0, stderr);
  const replies = JSON.parse(await readFile(path.join(directory, 'results.json'), 'utf8'));
  assert.equal(replies.length, inputs.length);
  assert.ok(replies.every(reply => reply.openWindows === 0));
  const [pages, empty, long, paragraphs, broken, sheets, slides] = replies;
  assert.deepEqual(pages.result, { text: '[第 1 页]\nFirst page\n\n[第 3 页]\nThird page', partial: true, overflow: false }, pages.error);
  assert.deepEqual(empty.result, { text: '', partial: true, overflow: false }, empty.error);
  assert.equal(long.result?.overflow, true, long.error);
  assert.deepEqual(paragraphs.result, { text: '合成第一段\n\nSecond paragraph', partial: false, overflow: false }, paragraphs.error);
  assert.ok(broken.error);
  assert.equal(sheets.result?.partial, true, sheets.error);
  assert.match(sheets.result.text, /\[工作表 首表 · A1:B500\]\n名称,数量\n合成,3[\s\S]*\[工作表 次表 · A1:B1\]\nSecond,5/);
  assert.doesNotMatch(sheets.result.text, /Outside extraction range/);
  assert.deepEqual(slides.result, { text: '[第 1 张幻灯片]\n演示顺序第一\n\n[第 2 张幻灯片]\n文件序号一', partial: false, overflow: false }, slides.error);
  console.log('Isolated Electron extracted PDF, DOCX, XLSX and PPTX from local renderer files and closed every extraction window.');
});
