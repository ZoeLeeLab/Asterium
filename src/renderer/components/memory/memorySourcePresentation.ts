import type { MemorySourceReadResult } from '../../../shared/memoryArchive';

export function sourceTime(value?: string) {
  if (!value) return '时间未记录';
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(value)) return value;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toLocaleString('zh-CN') : '时间未记录';
}

export function evidenceLabel(result: MemorySourceReadResult) {
  if (result.state === 'live') return '原消息仍在，内容一致';
  if (result.state === 'changed') return '原消息内容已变化，以下显示保存的摘录';
  if (result.state === 'frozen') return result.reason === 'source_access_denied'
    ? '当前无法访问原消息，以下显示保存的摘录' : '原消息不可用，以下显示保存的摘录';
  return '来源不可读取';
}
