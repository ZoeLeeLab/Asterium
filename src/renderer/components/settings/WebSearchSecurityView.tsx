import { useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';

export function WebSearchSecurityView({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const api = window.asteriumAgents;
  const [apiKey, setApiKey] = useState('');
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(Boolean(api?.webSearchCredentialStatus));
  const [replacing, setReplacing] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const showKeyInput = !configured || replacing;
  const dirty = Boolean(apiKey);

  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);

  useEffect(() => {
    let active = true;
    void api?.webSearchCredentialStatus?.()
      .then((status) => { if (active) setConfigured(status.configured); })
      .catch(() => { if (active) setError('暂时无法读取 Brave Key 状态。'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [api]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    if (!apiKey.trim()) return setError('请填写 Brave Search API Key。');
    if (!api?.saveWebSearchCredential) return setError('当前桌面桥接尚未提供系统安全凭据库。');
    setBusy(true);
    try {
      const status = await api.saveWebSearchCredential(apiKey);
      setConfigured(status.configured);
      setApiKey('');
      setReplacing(false);
      setNotice('Brave Key 已安全保存，API 伙伴会优先使用 Brave 搜索。');
    } catch (reason) {
      setError(reason instanceof Error && reason.message.includes('SECURE_STORAGE_UNAVAILABLE') ? '系统安全存储当前不可用，已拒绝保存 Key。' : 'Brave Key 保存失败。');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!api?.deleteWebSearchCredential) return setError('当前桌面桥接无法移除 Brave Key。');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.deleteWebSearchCredential();
      setConfigured(false);
      setApiKey('');
      setReplacing(false);
      setNotice('Brave Key 已移除，API 伙伴仍可使用免 Key 搜索。');
    } catch {
      setError('Brave Key 移除失败。');
    } finally {
      setBusy(false);
    }
  };

  return <form className="security-settings-card" aria-label="Brave 搜索凭据" onSubmit={save}>
    <div className="security-settings-card__heading">
      <span><KeyRound size={20} /></span>
      <div><h3>Brave 搜索凭据</h3><small>{configured ? '已安全保存' : '可选'}</small></div>
    </div>
    {showKeyInput && <label>Brave Search API Key<input type="password" autoComplete="off" value={apiKey} placeholder="BSA…" disabled={busy || !api?.saveWebSearchCredential} onChange={event => setApiKey(event.target.value)} /></label>}
    <small>从 Brave Search API 控制台获取 Key。启用后优先搜索 Brave，失败时回退到 DuckDuckGo Lite 和 Bing RSS。Key 保存在系统安全凭据库，搜索词会发送给实际使用的搜索服务。</small>
    {!api?.saveWebSearchCredential && <small role="status">请在星丛桌面应用中配置 Key。</small>}
    {notice && <small role="status">{notice}</small>}
    {error && <p data-feedback="error" className="form-error" role="alert">{error}</p>}
    <footer>
      {showKeyInput
        ? <button className="primary-button" type="submit" disabled={busy || !api?.saveWebSearchCredential || !apiKey.trim()}>{busy ? '处理中…' : configured ? '更新 Brave Key' : '保存 Brave Key'}</button>
        : <button className="secondary-button" type="button" disabled={busy || !api?.saveWebSearchCredential} onClick={() => { setReplacing(true); setNotice(''); setError(''); }}>更换 Key</button>}
      {replacing
        ? <button className="secondary-button" type="button" disabled={busy} onClick={() => { setReplacing(false); setApiKey(''); setError(''); }}>取消</button>
        : configured && <button className="secondary-button" type="button" disabled={busy || !api?.deleteWebSearchCredential} onClick={() => void remove()}><Trash2 size={14} />移除 Key</button>}
    </footer>
  </form>;
}
