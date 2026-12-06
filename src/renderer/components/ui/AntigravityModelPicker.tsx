import { ChevronDown, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import type { AntigravityModelCatalog, AntigravityModelSelection } from '../../../shared/antigravityModels';

export function AntigravityModelPicker({ partnerId, selection, disabled, onChange }: {
  partnerId: string;
  selection?: AntigravityModelSelection;
  disabled: boolean;
  onChange: (selection: AntigravityModelSelection) => void;
}) {
  const [catalog, setCatalog] = useState<AntigravityModelCatalog>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const load = async (refresh = false) => {
    const list = window.asteriumAgents?.listAntigravityModels;
    if (!list || pending.current || (catalog && !refresh)) return;
    pending.current = true; setLoading(true); setFailed(false);
    try { setCatalog(await list({ partnerId })); }
    catch { setFailed(true); }
    finally { pending.current = false; setLoading(false); }
  };
  const modelId = selection?.model ?? catalog?.currentModel ?? '';
  const available = catalog?.models.some(item => item.model === modelId);
  return <div className="quick-detail quick-detail--model">
    <span>选择模型</span>
    <span className="quick-model-select quick-model-select--codex">
      <select aria-label="选择 Antigravity 模型" aria-busy={loading} value={modelId} disabled={disabled || loading}
        onFocus={() => void load()} onChange={event => {
          if (catalog?.models.some(item => item.model === event.target.value)) onChange({ model: event.target.value });
        }}>
        {!available && <option value={modelId} disabled>{modelId || '官方默认模型'}</option>}
        {catalog?.models.map(item => <option key={item.model} value={item.model}>{item.displayName}</option>)}
      </select>
      <ChevronDown size={13} aria-hidden="true" />
    </span>
    <button type="button" className="text-button" disabled={disabled || loading} onClick={() => void load(true)}><RefreshCw size={13} className={loading ? 'spin' : undefined} />{loading ? '正在拉取…' : '拉取模型'}</button>
    <small role={failed ? 'status' : undefined}>{failed ? '读取失败，请检查官方 CLI 登录与网络后重试。'
      : catalog?.models.length === 0 ? '当前 CLI 未报告可选模型，继续使用官方默认。'
        : '按官方账号提供的模型选择，下一轮生效。'}</small>
  </div>;
}
