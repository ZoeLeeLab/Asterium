import type { DelegationBinaryDocument, DelegationDocumentText } from '../shared/delegationDocuments';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

const OFFICE_LIMITS = {
  maxEntries: 4_000, maxEntryUncompressedBytes: 32 * 1024 * 1024,
  maxTotalUncompressedBytes: 96 * 1024 * 1024, maxMediaBytes: 64 * 1024 * 1024, maxConcurrency: 4,
};
const MAX_PAGES_OR_SLIDES = 100;
const MAX_SHEETS = 24;
const MAX_SHEET_ROWS = 500;
const MAX_SHEET_COLUMNS = 128;

class DocumentText {
  private readonly sections: string[] = [];
  private length = 0;
  partial = false;
  overflow = false;

  constructor(private readonly budget: number) {}

  append(text: string) {
    const length = this.length + (this.sections.length ? 2 : 0) + text.length;
    if (length > this.budget) {
      this.overflow = true;
      return false;
    }
    this.length = length;
    this.sections.push(text);
    return true;
  }

  result(): DelegationDocumentText {
    return { text: this.sections.join('\n\n'), partial: this.partial, overflow: this.overflow };
  }
}

async function extractPdf(bytes: Uint8Array, output: DocumentText) {
  const pdf = await import('pdfjs-dist');
  pdf.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const loading = pdf.getDocument({ data: bytes, isEvalSupported: false, enableXfa: false, useWasm: false, disableFontFace: true });
  try {
    const document = await loading.promise;
    const end = Math.min(document.numPages, MAX_PAGES_OR_SLIDES);
    output.partial = end < document.numPages;
    for (let number = 1; number <= end; number++) {
      const page = await document.getPage(number);
      try {
        const content = await page.getTextContent();
        const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim();
        if (!text) output.partial = true;
        else if (!output.append(`[第 ${number} 页]\n${text}`)) break;
      } finally { page.cleanup(); }
    }
  } finally { await loading.destroy(); }
}

async function extractSheet(bytes: Uint8Array, output: DocumentText) {
  const { read, utils } = await import('xlsx');
  const workbook = read(bytes, { type: 'array', cellFormula: false, cellHTML: false,
    sheetRows: MAX_SHEET_ROWS + 1, sheets: Array.from({ length: MAX_SHEETS }, (_, index) => index) });
  output.partial = workbook.SheetNames.length > MAX_SHEETS;
  for (const name of workbook.SheetNames.slice(0, MAX_SHEETS)) {
    const sheet = workbook.Sheets[name];
    const fullRange = sheet?.['!fullref'] ?? sheet?.['!ref'];
    if (!fullRange) continue;
    const { s, e } = utils.decode_range(fullRange);
    const end = { r: Math.min(e.r, MAX_SHEET_ROWS - 1), c: Math.min(e.c, s.c + MAX_SHEET_COLUMNS - 1) };
    if (end.r < e.r || end.c < e.c) output.partial = true;
    if (end.r < s.r || end.c < s.c) continue;
    const range = utils.encode_range(s, end);
    const csv = utils.sheet_to_csv({ ...sheet, '!ref': range }, { blankrows: true, strip: true });
    if (csv.replaceAll(',', '').trim() && !output.append(`[工作表 ${name} · ${range}]\n${csv.trimEnd()}`)) break;
  }
}

const DRAWINGML = ['http://schemas.openxmlformats.org/drawingml/2006/main', 'http://purl.oclc.org/ooxml/drawingml/main'];
const RELATIONSHIPS = ['http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'http://purl.oclc.org/ooxml/officeDocument/relationships'];

function parseXml(xml: string) {
  if (!xml || /<!DOCTYPE/i.test(xml)) throw new Error('Invalid Office XML');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  if (document.getElementsByTagName('parsererror').length) throw new Error('Invalid Office XML');
  return document;
}

function extractSlides(files: Pick<Awaited<ReturnType<typeof import('@aiden0z/pptx-renderer')['parseZipLazyMedia']>>, 'presentation' | 'presentationRels' | 'slides'>, output: DocumentText) {
  const presentation = parseXml(files.presentation);
  const links = new Map<string, string>();
  const base = new URL('https://office.invalid/ppt/presentation.xml');
  for (const item of Array.from(parseXml(files.presentationRels).getElementsByTagNameNS('*', 'Relationship'))) {
    const target = item.getAttribute('Target');
    const id = item.getAttribute('Id');
    if (!id || !target || item.getAttribute('TargetMode') === 'External' || !item.getAttribute('Type')?.endsWith('/slide')) continue;
    const url = new URL(target, base);
    if (url.origin === base.origin) links.set(id, decodeURI(url.pathname.slice(1)));
  }
  const slides = Array.from(presentation.getElementsByTagNameNS('*', 'sldId'));
  output.partial = slides.length > MAX_PAGES_OR_SLIDES;
  for (const [index, slide] of slides.slice(0, MAX_PAGES_OR_SLIDES).entries()) {
    const id = RELATIONSHIPS.map(namespace => slide.getAttributeNS(namespace, 'id')).find(Boolean);
    const key = id ? links.get(id) : undefined;
    const xml = key ? files.slides.get(key) : undefined;
    if (!xml) {
      output.partial = true;
      continue;
    }
    const document = parseXml(xml);
    const paragraphs = Array.from(document.getElementsByTagNameNS('*', 'p')).filter(item => DRAWINGML.includes(item.namespaceURI ?? ''));
    const text = paragraphs.map(paragraph => Array.from(paragraph.getElementsByTagNameNS('*', 't'))
      .filter(item => DRAWINGML.includes(item.namespaceURI ?? '')).map(item => item.textContent ?? '').join('')).join('\n').trim();
    if (!text) output.partial = true;
    else if (!output.append(`[第 ${index + 1} 张幻灯片]\n${text}`)) break;
  }
}

export async function extractDelegationDocument(format: DelegationBinaryDocument, base64: string, budget: number): Promise<DelegationDocumentText> {
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const output = new DocumentText(budget);
  if (format === 'pdf') {
    await extractPdf(bytes, output);
  } else {
    const { parseZipLazyMedia } = await import('@aiden0z/pptx-renderer/browser');
    const files = await parseZipLazyMedia(bytes.buffer, OFFICE_LIMITS);
    if (!files.contentTypes) throw new Error('Invalid Office package');
    if (format === 'docx') {
      const mammoth = (await import('mammoth')).default;
      const document = await mammoth.extractRawText({ arrayBuffer: bytes.buffer });
      output.partial = document.messages.length > 0;
      output.append(document.value.trim());
    } else if (format === 'xlsx') {
      await extractSheet(bytes, output);
    } else if (format === 'pptx') {
      extractSlides(files, output);
    } else {
      throw new Error('Unsupported document format');
    }
  }
  return output.result();
}

Object.assign(globalThis, { extractDelegationDocument });
