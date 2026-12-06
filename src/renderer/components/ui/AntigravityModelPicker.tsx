import { ChevronDown, LoaderCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import type { AntigravityModelCatalog, AntigravityModelSelection } from '../../../shared/antigravityModels';

export function AntigravityModelPicker({ partnerId, selection, currentModel, sessionCatalog, disabled, onChange }: {
  partnerId: string;
  selection?: AntigravityModelSelection;
  currentModel?: string;
  sessionCatalog?: AntigravityModelCatalog;
  disabled: boolean;
  onChange: (selection: AntigravityModelSelection) => void;
}) {
  const [queriedCatalog, setCatalog] = useState<AntigravityModelCatalog>();
  const catalog = sessionCatalog ?? queriedCatalog;
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const load = async () => {
    const list = window.asteriumAgents?.listAntigravityModels;
    if (!list || pending.current || catalog) return;
    pending.current = true; setLoading(true); setFailed(false);
    try { setCatalog(await list({ partnerId })); }
    catch { setFailed(true); }
    finally { pending.current = false; setLoading(false); }
  };
  const modelId = selection?.model ?? currentModel ?? catalog?.currentModel ?? '';
  const available = catalog?.models.some(item => item.model === modelId);
  return <><label className="quick-detail quick-detail--model">
    <span>选择模型</span>
    <span className="quick-model-select quick-model-select--codex">
      <select aria-label="选择 Antigravity 模型" aria-busy={loading} value={modelId} disabled={disabled}
        onFocus={() => void load()} onChange={event => {
          if (catalog?.models.some(item => item.model === event.target.value)) onChange({ model: event.target.value, ...(selection?.thinkingLevel ? { thinkingLevel: selection.thinkingLevel } : {}) });
        }}>
        {!available && <option value={modelId} disabled>{modelId || '官方默认模型'}</option>}
        {catalog?.models.map(item => <option key={item.model} value={item.model}>{item.displayName}</option>)}
      </select>
      {loading ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
    </span>
    <small role={failed ? 'status' : undefined}>{failed ? '暂时无法读取模型列表，重新选择时会重试。'
      : catalog?.models.length === 0 ? '当前 CLI 未报告可选模型，继续使用官方默认。'
        : '选择会用于下一轮。'}</small>
  </label>{Boolean(catalog?.thinkingLevels?.length) && <label className="quick-detail quick-detail--model">
    <span>思考强度</span><span className="quick-model-select quick-model-select--codex">
      <select aria-label="选择 Antigravity 思考强度" disabled={disabled} value={selection?.thinkingLevel ?? catalog?.currentThinkingLevel ?? ''}
        onChange={event => { if (modelId && catalog?.thinkingLevels?.some(level => level.value === event.target.value)) onChange({ model: modelId, thinkingLevel: event.target.value }); }}>
        {catalog?.thinkingLevels?.map(level => <option key={level.value} value={level.value}>{level.displayName}</option>)}
      </select><ChevronDown size={13} aria-hidden="true" />
    </span><small>使用官方会话提供的选项，下一轮生效。</small>
  </label>}</>;
}
