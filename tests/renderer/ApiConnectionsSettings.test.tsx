import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiPartnerConnectionFields } from '../../src/renderer/components/settings/ApiPartnerConnectionFields';
import { saveApiPartnerConnection, newApiModel, type ApiConnectionValue } from '../../src/renderer/components/settings/apiPartnerConnection';
import { apiSitePreset } from '../../src/shared/apiPresets';
import type { ApiConfiguration, ApiConfigurationMutation } from '../../src/shared/apiConnections';

const configuration: ApiConfiguration = { version: 1, revision: 4, services: [{ id: 's', name: '通用服务', protocol: 'chat_completions', endpoint: 'https://fixture.invalid/v1', credentialRef: 'encrypted-ref', settings: { headers: [{ name: 'X-Site', credentialRef: 'header-ref' }] } }], models: [{ id: 'm', serviceId: 's', model: 'exact-model', name: '聊天模型', tools: true, images: false }], bindings: [] };
function setup(config = configuration) {
  let data = structuredClone(config);
  const mutate = vi.fn(async (request: ApiConfigurationMutation) => {
    if (request.action === 'service') data.services = [...data.services.filter(item => item.id !== request.value.id), request.value];
    if (request.action === 'model') data.models = [...data.models.filter(item => item.id !== request.value.id), request.value];
    if (request.action === 'delete_service') data.services = data.services.filter(item => item.id !== request.id);
    data = { ...data, revision: data.revision + 1 }; return structuredClone(data);
  });
  const save = vi.fn(async () => ({ credentialRef: 'new-ref', configured: true, masked: '••••' }));
  const list = vi.fn(async () => [{ id: 'model-a' }, { id: 'model-b' }]);
  const probe = vi.fn();
  window.asteriumAgents = { apiConnectionsGet: async () => structuredClone(data), apiConnectionsMutate: mutate, apiConnectionsProbe: probe, saveApiCredential: save, listApiModels: list } as never;
  return { mutate, save, list, probe };
}
const initial: ApiConnectionValue = { service: apiSitePreset('preset-deepseek'), provider: 'deepseek', endpoint: 'https://api.deepseek.com/chat/completions', apiKey: '', model: '' };
function Form({ value = initial, onChange = () => undefined, submit = () => undefined }: { value?: ApiConnectionValue; onChange?: (value: Partial<ApiConnectionValue>) => void; submit?: () => void }) {
  const [draft, setDraft] = useState(value);
  return <form onSubmit={event => { event.preventDefault(); submit(); }}><ApiPartnerConnectionFields value={draft} onChange={next => { setDraft(current => ({ ...current, ...next })); onChange(next); }} /></form>;
}

describe('API partner site configuration', () => {
  it('keeps OAuth accounts in their own cards, reuses authorization and never asks for an API Key', async () => {
    const { list, save } = setup();
    const account = { id: 'chatgpt-oauth-00000000-0000-4000-8000-000000000001', label: 'ChatGPT · 合成账号 · 0001', connected: true };
    const status = { accounts: [account], phase: 'idle' as const };
    const begin = vi.fn(async () => ({ ...status, phase: 'waiting' as const }));
    window.asteriumAgents!.chatGptOAuth = { status: async () => status, begin, cancel: async () => ({ ...status, phase: 'cancelled' }), signOut: async () => status, manageUsage: async () => status };
    render(<Form />);
    fireEvent.click(await screen.findByRole('button', { name: account.label }));
    const panel = screen.getByRole('region', { name: 'ChatGPT 授权' });
    const accountRow = within(panel).getByLabelText('当前登录账号');
    expect(accountRow).toHaveTextContent('合成账号 · 0001');
    expect(within(panel).getByText('已连接')).toBeInTheDocument();
    const login = within(panel).getByRole('button', { name: 'Continue with ChatGPT' });
    const modelField = within(panel).getByRole('combobox', { name: '模型' });
    const advanced = within(panel).getByText('高级模型设置');
    const signOut = within(panel).getByRole('button', { name: '退出此账号' });
    const usage = within(panel).getByRole('button', { name: '管理 ChatGPT 用量' });
    expect(usage.parentElement).toBe(within(panel).getByRole('button', { name: '拉取模型' }).parentElement);
    expect(usage.closest('footer')).toBeNull();
    for (const [before, after] of [[login, accountRow], [accountRow, modelField], [modelField, advanced], [advanced, signOut]]) {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑自定义站点' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '拉取模型' }));
    await screen.findByRole('option', { name: 'model-a' });
    expect(list).toHaveBeenCalledWith('responses', 'https://api.openai.com/v1', account.id, undefined, undefined);
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('高级模型设置'));
    expect(screen.queryByLabelText('温度')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with ChatGPT' }));
    await waitFor(() => expect(begin).toHaveBeenCalledWith(account.id));
    expect(await screen.findByRole('button', { name: '取消登录' })).toBeInTheDocument();
  });
  it('keeps remote revocation warnings visible after signing out', async () => {
    setup();
    const account = { id: 'chatgpt-oauth-00000000-0000-4000-8000-000000000001', label: 'ChatGPT · 合成账号', connected: true };
    const status = { accounts: [account], phase: 'idle' as const };
    window.asteriumAgents!.chatGptOAuth = {
      status: async () => status, begin: async () => status, cancel: async () => status, manageUsage: async () => status,
      signOut: async () => ({ accounts: [{ ...account, connected: false }], phase: 'idle', message: '本机已退出，未能确认远端撤销。请在 ChatGPT 设置中断开星丛。' }),
    };
    render(<Form />);
    fireEvent.click(await screen.findByRole('button', { name: account.label }));
    fireEvent.click(screen.getByRole('button', { name: '退出此账号' }));
    await screen.findByText(/本机已退出，未能确认远端撤销/);
    expect(screen.queryByRole('button', { name: '退出此账号' })).not.toBeInTheDocument();
  });
  it('loads the saved DeepSeek site in StrictMode and saves default-on image input with its existing credential', async () => {
    const saved = { ...apiSitePreset('preset-deepseek')!, credentialRef: 'existing-deepseek-key' };
    const previous = { ...newApiModel(saved, 'deepseek-existing'), id: 'first-model' };
    const { mutate, save } = setup({
      ...configuration, services: [saved], models: [previous], bindings: [{ partnerId: 'first-partner', modelId: previous.id }],
    });
    let draft = initial;
    render(<StrictMode><Form onChange={next => { draft = { ...draft, ...next }; }} /></StrictMode>);
    await screen.findByRole('button', { name: '更换 Key' });
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: '模型' }), { target: { value: 'deepseek-flash' } });
    fireEvent.click(screen.getByText('高级模型设置'));
    expect(screen.getByRole('switch', { name: '启用聊天图片输入' })).toBeChecked();
    await expect(saveApiPartnerConnection(draft, saved.credentialRef)).resolves.toEqual(expect.any(String));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ action: 'model', value: expect.objectContaining({ serviceId: saved.id, model: 'deepseek-flash', images: true }) }));
    expect(save).not.toHaveBeenCalled();
  });
  it('shows five directly selectable presets and advanced settings closed', () => {
    setup(); const { container } = render(<Form />);
    const sites = within(screen.getByRole('navigation', { name: 'API 站点' }));
    for (const name of ['DeepSeek', 'Kimi', 'OpenAI', 'Anthropic', '硅基流动', '自定义链接']) expect(sites.getByRole('button', { name })).toBeInTheDocument();
    expect(sites.queryByRole('combobox')).not.toBeInTheDocument();
    expect(sites.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('完整 API 端点')).not.toBeInTheDocument();
    expect(container.querySelector('details[open]')).toBeNull();
    expect(screen.getByLabelText('API Key')).toHaveValue('');
  });
  it('makes disabled tools visible without enabling them, then reflects an explicit opt-in', async () => {
    setup(); const changed = vi.fn();
    const model = { ...configuration.models[0], tools: false };
    render(<Form value={{ ...initial, service: configuration.services[0], model: model.model, modelConfig: model }} onChange={changed} />);
    expect(screen.getByText(/工具调用未启用：伙伴只能文字聊天/)).toBeInTheDocument();
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('高级模型设置'));
    fireEvent.click(screen.getByRole('switch', { name: '启用工具调用' }));
    expect(screen.getByText('工具调用已启用；实际操作仍遵循会话权限与审批。')).toBeInTheDocument();
    expect(changed.mock.calls.at(-1)?.[0].modelConfig.tools).toBe(true);
    fireEvent.change(screen.getByLabelText('输入预算（token 上限）'), { target: { value: '12000' } });
    const autoCompact = screen.getByRole('switch', { name: '启用自动压缩' });
    expect(autoCompact).not.toBeChecked();
    fireEvent.click(autoCompact);
    expect(autoCompact).toBeChecked();
    expect(changed.mock.calls.at(-1)?.[0].modelConfig).toMatchObject({
      tools: true, images: model.images, settings: { inputBudget: 12000, autoCompact: true },
    });
  });
  it('reuses saved site credentials, fetches selectable models, and preserves saved model capabilities', async () => {
    const { list } = setup(); const changed = vi.fn(); render(<Form onChange={changed} />);
    const customSite = await screen.findByRole('button', { name: /^通用服务/ });
    fireEvent.click(customSite);
    expect(customSite).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '更换 Key' }));
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'unsaved-replacement' } });
    fireEvent.click(screen.getByRole('button', { name: '取消更换' }));
    expect(screen.queryByLabelText('API Key')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '拉取模型' }));
    await screen.findByRole('option', { name: 'model-a' });
    expect(list).toHaveBeenCalledWith('openai', 'https://fixture.invalid/v1', 'encrypted-ref', undefined, 's');
    fireEvent.change(screen.getByRole('combobox', { name: '模型' }), { target: { value: 'exact-model' } });
    expect(changed.mock.calls.at(-1)?.[0].modelConfig).toMatchObject({ id: 'm', tools: true });
  });
  it('does not carry keys or stale model results across sites', async () => {
    const { list } = setup(); let complete!: (models: { id: string }[]) => void;
    list.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    render(<Form />);
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'transient' } });
    fireEvent.click(screen.getByRole('button', { name: '拉取模型' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kimi' }));
    complete([{ id: 'wrong-site-model' }]);
    await waitFor(() => expect(screen.getByRole('button', { name: '拉取模型' })).toBeEnabled());
    expect(screen.getByLabelText('API Key')).toHaveValue('');
    expect(screen.queryByRole('option', { name: 'wrong-site-model' })).not.toBeInTheDocument();
  });
  it('saves a custom site with optional headers encrypted, without sending a model request or submitting the partner', async () => {
    const { mutate, save, probe } = setup(); const submit = vi.fn(); render(<Form submit={submit} />);
    await screen.findByRole('button', { name: /^通用服务/ });
    fireEvent.click(screen.getByRole('button', { name: '自定义链接' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const editor = within(screen.getByRole('region', { name: '新增自定义站点' }));
    fireEvent.change(editor.getByLabelText('名称'), { target: { value: '我的中转站' } });
    fireEvent.change(editor.getByLabelText('地址'), { target: { value: 'https://other.invalid/v1' } });
    fireEvent.change(editor.getByLabelText('API Key'), { target: { value: 'fixture-secret' } });
    fireEvent.change(editor.getByLabelText('Headers（可选）'), { target: { value: '{"X-Custom":"header-secret"}' } });
    expect(editor.getByRole('button', { name: '保存站点' })).toBeEnabled();
    fireEvent.keyDown(editor.getByLabelText('地址'), { key: 'Enter' });
    await screen.findByRole('button', { name: /^我的中转站/ });
    const sites = within(screen.getByRole('region', { name: 'API Key 连接' }));
    expect(sites.getAllByRole('button').map(button => button.getAttribute('aria-label') ?? button.textContent)).toEqual([
      'DeepSeek', 'Kimi', 'OpenAI', 'Anthropic', '硅基流动', '通用服务', '我的中转站', '自定义链接',
    ]);
    expect(save).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(mutate.mock.calls)).not.toContain('fixture-secret');
    expect(JSON.stringify(mutate.mock.calls)).not.toContain('header-secret');
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ action: 'service', expectedRevision: 4, value: expect.objectContaining({ credentialRef: 'new-ref', settings: { headers: [{ name: 'X-Custom', credentialRef: 'new-ref' }] } }) }));
    expect(probe).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '编辑自定义站点' })).toBeInTheDocument();
  });
  it('keeps an existing key/headers on edit, and allows deleting an unused site', async () => {
    const { mutate, save } = setup(); render(<Form />);
    fireEvent.click(await screen.findByRole('button', { name: /^通用服务/ }));
    fireEvent.click(screen.getByRole('button', { name: '编辑自定义站点' }));
    let editor = within(screen.getByRole('region', { name: '编辑自定义站点' }));
    expect(editor.getByLabelText('Headers（可选）')).toHaveValue('');
    fireEvent.change(editor.getByLabelText('名称'), { target: { value: '改名服务' } });
    fireEvent.click(editor.getByRole('button', { name: '保存站点' }));
    await screen.findByRole('button', { name: /^改名服务/ });
    expect(save).not.toHaveBeenCalled();
    expect(mutate.mock.calls[0][0]).toMatchObject({ value: { credentialRef: 'encrypted-ref', settings: configuration.services[0].settings } });
    fireEvent.click(screen.getByRole('button', { name: '编辑自定义站点' }));
    editor = within(screen.getByRole('region', { name: '编辑自定义站点' }));
    fireEvent.click(editor.getByRole('button', { name: '删除' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^改名服务/ })).not.toBeInTheDocument());
    expect(mutate.mock.calls.at(-1)?.[0]).toMatchObject({ action: 'delete_service', id: 's' });
  });
  it('protects an in-use site and rejects invalid headers before encrypting secrets', async () => {
    const { save, mutate } = setup({ ...configuration, bindings: [{ partnerId: 'p', modelId: 'm' }] }); render(<Form />);
    fireEvent.click(await screen.findByRole('button', { name: /^通用服务/ }));
    fireEvent.click(screen.getByRole('button', { name: '编辑自定义站点' }));
    const editor = within(screen.getByRole('region', { name: '编辑自定义站点' }));
    expect(editor.getByRole('button', { name: '删除' })).toBeDisabled();
    fireEvent.change(editor.getByLabelText('Headers（可选）'), { target: { value: '{"Authorization":"secret"}' } });
    fireEvent.click(editor.getByRole('button', { name: '保存站点' }));
    await editor.findByRole('alert'); expect(save).not.toHaveBeenCalled(); expect(mutate).not.toHaveBeenCalled();
  });
  it('reuses unchanged models but clones changed model settings rather than affecting another partner', async () => {
    const { mutate } = setup(); const service = configuration.services[0], model = configuration.models[0];
    const value = { ...initial, service, model: model.model, modelConfig: model };
    expect(await saveApiPartnerConnection(value, service.credentialRef)).toBe('m'); expect(mutate).not.toHaveBeenCalled();
    const next = await saveApiPartnerConnection({ ...value, modelConfig: { ...model, tools: false } }, service.credentialRef);
    expect(next).not.toBe('m'); expect(mutate.mock.calls[0][0]).toMatchObject({ action: 'model', value: { tools: false, serviceId: 's' } });
  });
  it('defaults every new model to tools enabled and preserves the required Anthropic output limit', () => {
    for (const id of ['preset-deepseek', 'preset-kimi', 'preset-openai', 'preset-anthropic', 'preset-siliconflow']) {
      const site = apiSitePreset(id); if (site) expect(newApiModel(site, 'model').tools).toBe(true);
    }
    expect(newApiModel(apiSitePreset('preset-anthropic')!, 'claude-model')).toMatchObject({ tools: true, settings: { maxOutputTokens: 4096 } });
  });

  it('defaults image input on for new model profiles from any preset', () => {
    for (const id of ['preset-deepseek', 'preset-kimi', 'preset-openai', 'preset-anthropic', 'preset-siliconflow']) {
      expect(newApiModel(apiSitePreset(id)!, 'synthetic-model').images).toBe(true);
    }
  });

  it('starts the advanced image checkbox enabled for a new model, but preserves a saved explicit off', async () => {
    setup(); const view = render(<Form value={{ ...initial, service: configuration.services[0], model: 'new-synthetic-model' }} />);
    fireEvent.click(screen.getByText('高级模型设置')); expect(screen.getByRole('switch', { name: '启用聊天图片输入' })).toBeChecked();
    view.unmount(); render(<Form value={{ ...initial, service: configuration.services[0], model: 'exact-model', modelConfig: configuration.models[0] }} />);
    fireEvent.click(screen.getByText('高级模型设置')); expect(screen.getByRole('switch', { name: '启用聊天图片输入' })).not.toBeChecked();
  });
});
