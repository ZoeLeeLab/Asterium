import { useEffect, useRef, useState } from 'react';
import { apiServiceSchema, type ApiConfiguration, type ApiService } from '../../../shared/apiConnections';
import { apiEndpoint } from '../../../shared/apiEndpoints';
import { ApiServiceAdvanced } from './ApiAdvancedFields';

export function ApiSiteEditor({ initial, data, onClose, onSaved }: { initial?: ApiService; data: ApiConfiguration; onClose: () => void; onSaved: (data: ApiConfiguration, service?: ApiService) => void }) {
  const [service, setService] = useState<ApiService>(initial ?? { id: crypto.randomUUID(), name: '', endpoint: '', protocol: 'chat_completions', credentialRef: '' });
  const [key, setKey] = useState(''), [headers, setHeaders] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const title = initial ? '编辑自定义站点' : '新增自定义站点';
  const inUse = data.bindings.filter(binding => data.models.some(model => model.id === binding.modelId && model.serviceId === service.id)).length;
  useEffect(() => { nameInput.current?.focus(); }, []);
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch { setError('未保存。请检查名称、地址、Key 和 Headers。若站点配置已变更，请取消后重新打开伙伴设置。'); } finally { setBusy(false); }
  };
  const save = async () => {
    const bridge = window.asteriumAgents!;
    apiEndpoint(service.endpoint, service.protocol, service.settings?.path);
    const parsed: unknown = headers.trim() ? JSON.parse(headers) : undefined;
    if (parsed !== undefined && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.values(parsed).some(value => typeof value !== 'string' || /[\r\n]/.test(value)))) throw new Error('INVALID_HEADERS');
    const headerValues = parsed as Record<string, string> | undefined;
    // Validate before writing any secret to the encrypted store.
    apiServiceSchema.parse({ ...service, credentialRef: service.credentialRef || 'pending', settings: { ...service.settings, headers: headerValues ? Object.keys(headerValues).map(name => ({ name, credentialRef: 'pending' })) : service.settings?.headers } });
    if (!key && !service.credentialRef && service.settings?.auth !== 'none') throw new Error('KEY_REQUIRED');
    const credentialRef = key ? (await bridge.saveApiCredential!(key)).credentialRef : service.settings?.auth === 'none' ? 'none' : service.credentialRef;
    const refs = headerValues ? await Promise.all(Object.entries(headerValues).map(async ([name, secret]) => ({ name, credentialRef: (await bridge.saveApiCredential!(secret)).credentialRef }))) : service.settings?.headers;
    const value = apiServiceSchema.parse({ ...service, credentialRef, settings: { ...service.settings, headers: refs } });
    const next = await bridge.apiConnectionsMutate!({ action: 'service', expectedRevision: data.revision, value });
    onSaved(next, value);
  };
  return <section className="api-site-editor" aria-label={title} onChange={event => event.stopPropagation()} onKeyDown={event => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    void run(save);
  }}>
      <div className="api-site-heading"><h3>{title}</h3></div>
      <fieldset disabled={busy} className="api-site-fields">
        <label>名称<input ref={nameInput} required value={service.name} onChange={event => setService({ ...service, name: event.target.value })} /></label>
        <label>地址<input required value={service.endpoint} placeholder="https://api.example.com/v1" onChange={event => setService({ ...service, endpoint: event.target.value })} /></label>
        <label>API Key<input type="password" autoComplete="off" value={key} placeholder={service.credentialRef ? '已安全保存，留空保持不变' : '填写 API Key'} onChange={event => setKey(event.target.value)} /></label>
        <label>Headers（可选）<textarea value={headers} placeholder={'{"X-Custom-Header":"value"}'} onChange={event => setHeaders(event.target.value)} rows={2} /></label>
        <small>留空保留已有 Headers，输入 {'{}'} 清除；值加密保存，不会回显。{service.settings?.headers?.map(item => item.name).join('、')}</small>
        <label>API 协议<select value={service.protocol} onChange={event => setService({ ...service, protocol: event.target.value as ApiService['protocol'], legacyDeepSeek: false })}><option value="chat_completions">OpenAI Chat Completions</option><option value="responses">OpenAI Responses</option><option value="anthropic_messages">Anthropic Messages</option><option value="gemini">Gemini 原生接口</option></select></label>
        {inUse > 0 && <small>{inUse} 位伙伴使用此站点，连接修改在下一轮生效。删除前请先为这些伙伴更换站点。</small>}
        <ApiServiceAdvanced value={service} onChange={setService} headers={headers} onHeaders={setHeaders} showHeaders={false} />
      </fieldset>
      {error && <p data-feedback="error" role="alert">{error}</p>}
      <footer className="api-site-editor-actions">
        {initial && <button className="danger-button" type="button" disabled={busy || inUse > 0} onClick={() => void run(async () => { const next = await window.asteriumAgents!.apiConnectionsMutate!({ action: 'delete_service', expectedRevision: data.revision, id: service.id }); onSaved(next); })}>删除</button>}
        <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>取消</button>
        <button className="primary-button" type="button" disabled={busy} onClick={() => void run(save)}>{busy ? '保存中…' : '保存站点'}</button>
      </footer>
  </section>;
}
