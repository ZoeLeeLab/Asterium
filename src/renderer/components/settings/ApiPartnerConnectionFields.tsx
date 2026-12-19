import { useFeedbackState } from '../../app/useFeedbackState';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pencil, RefreshCw } from 'lucide-react';
import { apiProviderForProtocol, type ApiConfiguration, type ApiService } from '../../../shared/apiConnections';
import { API_SITE_PRESETS, apiSitePreset } from '../../../shared/apiPresets';
import type { ApiModelSummary } from '../../../shared/agentProtocol';
import { ApiModelAdvanced } from './ApiAdvancedFields';
import { ApiSiteEditor } from './ApiSiteEditor';
import { ApiSiteList } from './ApiSiteList';
import { newApiModel, type ApiConnectionValue } from './apiPartnerConnection';
import { CHATGPT_API_ENDPOINT, chatGptOAuthService, type ChatGptOAuthSnapshot } from '../../../shared/chatGptOAuth';
import { ChatGptOAuthPanel } from './ChatGptOAuthPanel';

const emptyConfiguration: ApiConfiguration = { version: 1, revision: 0, services: [], models: [], bindings: [] };
export function ApiPartnerConnectionFields({ value, onChange, onDirty, onSiteEditorChange }: {
  value: ApiConnectionValue;
  onChange: (value: Partial<ApiConnectionValue>) => void;
  onDirty?: () => void;
  onSiteEditorChange?: (open: boolean) => void;
}) {
  const [data, setData] = useState(emptyConfiguration);
  const [oauth, setOAuth] = useState<ChatGptOAuthSnapshot>({ accounts: [], phase: 'idle' });
  const [models, setModels] = useState<ApiModelSummary[]>([]);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activeProbe, setActiveProbe] = useState<string>(), [probeNotice, setProbeNotice, probeTone, setProbeFeedback] = useFeedbackState('info');
  const [editor, setEditor] = useState<{ service?: ApiService }>();
  const [editingKey, setEditingKey] = useState(false);
  const sequence = useRef(0);
  const modelEdited = useRef(false);
  const activeRequest = useRef(false);
  const service = value.service ?? apiSitePreset('preset-deepseek')!;
  const isOAuth = service.id.startsWith('chatgpt-oauth-');
  const editorOpen = Boolean(editor);
  const changeEditor = (next?: { service?: ApiService }) => {
    setEditor(next);
    onSiteEditorChange?.(Boolean(next));
  };
  useEffect(() => () => onSiteEditorChange?.(false), [onSiteEditorChange]);
  useEffect(() => {
    let alive = true;
    void window.asteriumAgents?.chatGptOAuth?.status().then(next => { if (alive) setOAuth(next); }).catch(() => { if (alive) setError('ChatGPT 账号状态读取失败。'); });
    const initialSequence = sequence.current;
    void window.asteriumAgents?.apiConnectionsGet?.().then(config => {
      if (!alive) return;
      setData(config);
      const saved = config.services.find(item => item.id === value.service?.id);
      if (saved && !value.service?.credentialRef && !value.apiKey && !value.model && !modelEdited.current && sequence.current === initialSequence) onChange({ service: saved, selectedCredentialRef: saved.credentialRef });
    }).catch(() => { if (alive) setError('站点读取失败，请重新打开伙伴设置。'); });
    const requestSequence = sequence;
    return () => { alive = false; requestSequence.current++; };
  // Hydration applies only to the initial untouched form; later edits stay in the draft.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const resetModels = () => { sequence.current++; activeRequest.current = false; setBusy(false); setModels([]); setModelsOpen(false); setError(''); };
  const selectService = (selected: ApiService) => {
    onDirty?.();
    resetModels();
    setEditingKey(false);
    onChange({ ...value, service: selected, modelId: undefined, modelConfig: undefined, selectedCredentialRef: selected.credentialRef,
      provider: selected.legacyDeepSeek ? 'deepseek' : apiProviderForProtocol(selected.protocol), endpoint: selected.endpoint, apiKey: '', model: '', advancedError: '' });
  };
  const chooseModel = (id: string) => {
    modelEdited.current = true;
    onDirty?.();
    const saved = data.models.find(item => item.serviceId === service.id && item.model === id);
    onChange({ ...value, model: id, modelId: saved?.id, modelConfig: saved ?? newApiModel(service, id), advancedError: '' });
    setModelsOpen(false);
  };
  const loadModels = async () => {
    if (activeRequest.current) return;
    const request = ++sequence.current;
    activeRequest.current = true; setBusy(true); setError('');
    try {
      const bridge = window.asteriumAgents;
      if (!bridge?.listApiModels) throw new Error('UNAVAILABLE');
      if (!value.apiKey && !service.credentialRef && service.settings?.auth !== 'none') throw new Error('KEY_REQUIRED');
      const saved = data.services.some(item => item.id === service.id);
      const result = await bridge.listApiModels(value.provider, service.endpoint, service.credentialRef || undefined, value.apiKey || undefined, saved ? service.id : undefined);
      if (sequence.current !== request) return;
      setModels(result); setModelsOpen(true);
      if (!result.length) setError('站点未返回模型，可以手动填写模型 ID。');
    } catch (cause) {
      if (sequence.current === request) setError(isOAuth ? '模型列表读取失败，请检查网络或重新授权此 ChatGPT 账号。' : cause instanceof Error && cause.message === 'KEY_REQUIRED' ? '请先填写 API Key。' : '模型列表读取失败，请检查 Key 和站点配置；也可以手动填写模型 ID。');
    } finally { if (sequence.current === request) { activeRequest.current = false; setBusy(false); } }
  };
  const isPreset = API_SITE_PRESETS.some(item => item.id === service.id);
  const presets = API_SITE_PRESETS.map(preset => data.services.find(item => item.id === preset.id) ?? { ...preset, credentialRef: '' });
  const customSites = data.services.filter(item => !item.id.startsWith('chatgpt-oauth-') && !API_SITE_PRESETS.some(preset => preset.id === item.id));
  if (!isOAuth && !isPreset && !customSites.some(item => item.id === service.id)) customSites.push(service);
  const needsKey = !isOAuth && service.settings?.auth !== 'none';
  const hasSavedKey = needsKey && Boolean(service.credentialRef);
  const showKeyField = needsKey && (!hasSavedKey || editingKey || Boolean(value.apiKey));
  const model = value.modelConfig ?? newApiModel(service, value.model);
  const probe = async (tools: boolean) => {
    setActiveProbe(model.id); setProbeNotice('');
    try {
      const result = await window.asteriumAgents!.apiConnectionsProbe!(model.id, tools);
      setProbeFeedback(tools ? result.toolCall ? '测试工具调用通过；未执行文件或命令。' : '未返回预期工具调用。' : `测试回复：${result.text || '无文字回复'}`, tools && !result.toolCall ? 'warning' : 'success');
    } catch { setProbeFeedback('测试未完成，请检查配置或取消状态。', 'warning'); } finally { setActiveProbe(undefined); }
  };
  const connectionFields = (usageAction?: ReactNode) => <>
        <div className="api-config-grid api-connection-basics">
          {!isOAuth && <div className={showKeyField ? undefined : 'api-config-wide'}>
            {hasSavedKey && <div className="api-key-status">
              <small>已保存 Key</small>
              {showKeyField
                ? <button className="text-button" type="button" onClick={() => { setEditingKey(false); if (value.apiKey) { resetModels(); onChange({ apiKey: '' }); } }}>取消更换</button>
                : <button className="text-button" type="button" onClick={() => setEditingKey(true)}>更换 Key</button>}
            </div>}
            {!needsKey && !isOAuth && <small>此站点无需 API Key。</small>}
            {showKeyField && <label>API Key<input type="password" autoComplete="off" value={value.apiKey} placeholder={hasSavedKey ? '输入新的 API Key' : '填写该站点的 API Key'} onChange={event => { resetModels(); onDirty?.(); onChange({ apiKey: event.target.value }); }} /></label>}
          </div>}
          <div className={`api-model-row${showKeyField ? '' : ' api-config-wide'}`}><label>模型<div className="api-model-picker"><input aria-label="模型" value={value.model} role="combobox" aria-expanded={modelsOpen && models.length > 0} aria-controls="api-site-model-options" aria-autocomplete="list" placeholder="拉取后选择，或填写模型 ID" onFocus={() => setModelsOpen(true)} onKeyDown={event => { if (event.key === 'Escape') setModelsOpen(false); }} onChange={event => chooseModel(event.target.value)} onBlur={event => { if (!event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) setModelsOpen(false); }} />
            {modelsOpen && models.length > 0 && <div className="api-model-options" id="api-site-model-options" role="listbox" aria-label="可用模型">{models.map(item => <button type="button" role="option" aria-selected={item.id === value.model} key={item.id} onMouseDown={event => event.preventDefault()} onClick={() => chooseModel(item.id)}><strong>{item.id}</strong>{item.ownedBy && <small>{item.ownedBy}</small>}</button>)}</div>}
          </div></label><div className="api-model-actions"><button className="secondary-button" type="button" disabled={busy || (isOAuth && !oauth.accounts.some(a => a.id === service.id && a.connected))} onClick={() => void loadModels()}><RefreshCw size={15} className={busy ? 'is-spinning' : undefined} />{busy ? '正在拉取…' : '拉取模型'}</button>{usageAction}</div></div>
        </div>
        <small data-feedback={error ? 'error' : 'info'} role="status">{error || (models.length ? `已读取 ${models.length} 个模型，点击模型框选择。` : !needsKey || hasSavedKey || value.apiKey ? '可拉取模型，或手动填写模型 ID。' : '填写 Key 后拉取模型，也可以手动填写模型 ID。')}</small>
        {value.model && <p className="appearance-hint">{model.tools ? '工具调用已启用；实际操作仍遵循会话权限与审批。' : '工具调用未启用：伙伴只能文字聊天，不能创建自动化或调用文件、记忆等工具。如需使用，请在“高级模型设置”打开“启用工具调用”并保存伙伴，下一轮生效。'}</p>}
        {value.apiKey && data.bindings.some(binding => data.models.some(item => item.id === binding.modelId && item.serviceId === service.id)) && <small>此站点由多个伙伴共用，保存新 Key 将同时更新使用该站点的伙伴。</small>}
        <ApiModelAdvanced chatGptPlan={isOAuth} key={`${service.id}:${value.model}:${model.id}`} value={model} onChange={next => onChange({ modelConfig: next })} onError={advancedError => onChange({ advancedError })}>
          <div className="studio-mcp-actions"><button type="button" className="secondary-button" disabled={!model.id || Boolean(activeProbe) || Boolean(value.apiKey)} onClick={() => void probe(false)}>发送测试对话（会调用 API）</button><button type="button" className="secondary-button" disabled={!model.id || Boolean(activeProbe) || Boolean(value.apiKey)} onClick={() => void probe(true)}>测试工具调用（会调用 API）</button>{activeProbe && <button type="button" className="secondary-button" onClick={() => void window.asteriumAgents?.apiConnectionsCancelProbe?.(activeProbe)}>取消测试</button>}</div>
          <small>测试使用已保存的模型配置；修改后请先保存伙伴，再进入编辑测试。</small>{probeNotice && <p data-feedback={probeTone} role="status">{probeNotice}</p>}
        </ApiModelAdvanced>
        {value.advancedError && <p data-feedback="error" role="alert">{value.advancedError}</p>}
  </>;
  return <fieldset className="form-section api-partner-connection"><legend>模型连接</legend>
    <div className="api-site-layout">
      <ApiSiteList presets={presets} customSites={customSites} oauthSites={oauth.accounts.map(chatGptOAuthService)} onAddOAuth={() => selectService({ id: 'chatgpt-oauth-new', name: 'ChatGPT', protocol: 'responses', endpoint: CHATGPT_API_ENDPOINT, credentialRef: '' })} selectedId={value.service?.id ?? ''} editing={editorOpen} onSelect={site => { if (site.id !== value.service?.id) selectService(site); }} onAdd={() => changeEditor({})} />
      {editor && <ApiSiteEditor initial={editor.service} data={data} onClose={() => changeEditor()} onSaved={(next, selected) => {
        setData(next);
        changeEditor();
        selectService(selected ?? next.services.find(item => item.id === 'preset-deepseek') ?? apiSitePreset('preset-deepseek')!);
      }} />}
      <div className="api-connection-config" hidden={editorOpen}>
        <div className="api-site-heading">
          <h3>{isOAuth ? 'ChatGPT' : service.name}</h3>
          {!isPreset && !isOAuth && <button className="secondary-button" type="button" aria-label="编辑自定义站点" onClick={() => changeEditor({ service })}><Pencil size={15} />编辑站点</button>}
        </div>
        {isOAuth ? <ChatGptOAuthPanel key={service.id} accountId={oauth.accounts.some(a => a.id === service.id) ? service.id : undefined} snapshot={oauth} onChange={setOAuth}>
          {usageAction => <>
            {service.id === 'chatgpt-oauth-new' && oauth.phase === 'complete' && <small>授权已保存，请点击左侧对应账号。</small>}
            {connectionFields(usageAction)}
          </>}
        </ChatGptOAuthPanel> : connectionFields()}

      </div>
    </div>
  </fieldset>;
}
