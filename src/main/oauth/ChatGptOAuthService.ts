import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { ApiModelSummary } from '../../shared/agentProtocol';
import { CHATGPT_API_ENDPOINT, CHATGPT_OAUTH_PREFIX, type ChatGptOAuthSnapshot } from '../../shared/chatGptOAuth';
import { ChatGptOAuthStore, type ChatGptRegistration, type ChatGptSession } from './ChatGptOAuthStore';
import { CHATGPT_AUTHORIZE_ENDPOINT, CHATGPT_ISSUER, CHATGPT_RESOURCE, CHATGPT_TOKEN_ENDPOINT, chatGptJson, chatGptTokensSchema, validateChatGptIdentity } from './chatGptOidc';
import { startOAuthLoopback } from './OAuthLoopback';

type Attempt = { controller: AbortController; close?: () => void; timer?: ReturnType<typeof setTimeout>; account?: ChatGptRegistration };
const requiredScopes = ['chatgpt.tokens.use.direct', 'resource.invoke'];
export class ChatGptOAuthService {
  private phase: ChatGptOAuthSnapshot['phase'] = 'idle';
  private message?: string;
  private attempt?: Attempt;
  private disposed = false;
  private queue = Promise.resolve();
  private readonly sessions = new Map<string, AbortController>();
  constructor(private readonly store: ChatGptOAuthStore, private readonly openBrowser: (url: string) => Promise<unknown>, private readonly fetcher: typeof fetch = fetch) {}
  async status(): Promise<ChatGptOAuthSnapshot> {
    return { accounts: (await this.store.accounts()).map(({ id, label, connected }) => ({ id, label, connected })), phase: this.phase, message: this.message };
  }
  async begin(accountId?: string) {
    if (this.disposed || this.attempt) throw new Error('CHATGPT_LOGIN_BUSY');
    const attempt: Attempt = { controller: new AbortController() }; this.attempt = attempt;
    this.phase = 'waiting'; this.message = undefined;
    try {
      if (accountId) {
        attempt.account = (await this.store.accounts()).find(a => a.id === accountId);
        if (!attempt.account) throw new Error('CHATGPT_ACCOUNT_INVALID');
      }
      const hostId = await this.store.hostId();
      const state = randomBytes(32).toString('base64url'), nonce = randomBytes(32).toString('base64url'), verifier = randomBytes(48).toString('base64url');
      const listener = await startOAuthLoopback(state, query => { void this.complete(attempt, query, nonce, verifier, listener.redirectUri); });
      attempt.close = listener.close;
      if (this.attempt !== attempt) { listener.close(); return this.status(); }
      const url = new URL(CHATGPT_AUTHORIZE_ENDPOINT);
      const query = { client_id: attempt.account?.clientId ?? 'dynamic_agent_client', ext_agent_host_id: hostId, response_type: 'code', redirect_uri: listener.redirectUri,
        scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', resource: CHATGPT_RESOURCE, state, nonce,
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') };
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
      if (!attempt.account) url.searchParams.set('agent_name_hint', 'Asterium');
      else { const old = await this.store.session(attempt.account.id); if (old?.tokens.id_token) url.searchParams.set('id_token_hint', old.tokens.id_token); }
      if (this.attempt !== attempt) return this.status();
      attempt.timer = setTimeout(() => this.finish(attempt, 'failed', '授权等待超时，请重新登录。'), 5 * 60 * 1000); attempt.timer.unref();
      await this.openBrowser(url.toString());
    } catch { this.finish(attempt, 'failed', '未能打开官方授权，请检查网络后重试。'); }
    return this.status();
  }
  async cancel() { if (this.attempt) this.finish(this.attempt, 'cancelled', '已取消登录。'); return this.status(); }
  async manageUsage() { await this.openBrowser('https://chatgpt.com/settings/usage'); return this.status(); }
  private async complete(attempt: Attempt, query: URLSearchParams, nonce: string, verifier: string, redirectUri: string) {
    if (this.attempt !== attempt) return;
    this.phase = 'exchanging'; attempt.close?.();
    try {
      if (query.has('error')) throw new Error('DENIED');
      const clientId = query.get('client_id') ?? attempt.account?.clientId;
      if (!clientId || clientId === 'dynamic_agent_client' || clientId.length > 240 || (attempt.account && clientId !== attempt.account.clientId)) throw new Error('CLIENT_INVALID');
      const code = query.get('code'); if (!code) throw new Error('CODE_REQUIRED');
      const raw = await chatGptJson(this.fetcher, CHATGPT_TOKEN_ENDPOINT, { method: 'POST', signal: attempt.controller.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri, resource: CHATGPT_RESOURCE }).toString() });
      const tokens = chatGptTokensSchema.parse(raw);
      if (!tokens.id_token) throw new Error('ID_REQUIRED');
      const identity = await validateChatGptIdentity(tokens.id_token, clientId, nonce, this.fetcher);
      if (attempt.account && identity.subject !== attempt.account.subject) throw new Error('IDENTITY_CHANGED');
      const scopes = (tokens.scope ?? '').split(/\s+/);
      if (!requiredScopes.every(s => scopes.includes(s))) throw new Error('SCOPE_REQUIRED');
      await this.exclusive(async () => {
        if (this.attempt !== attempt || this.disposed) return;
        const existing = (await this.store.accounts()).find(a => a.subject === identity.subject && a.clientId === clientId);
        if (this.attempt !== attempt || this.disposed) return;
        const id = attempt.account?.id ?? existing?.id ?? `${CHATGPT_OAUTH_PREFIX}${randomUUID()}`;
        const account = { id, clientId, subject: identity.subject, label: `ChatGPT · ${identity.email ?? '账号'} · ${id.slice(-4)}`, connected: true };
        await this.store.save(account, { tokens, scopes, expiresAt: Date.now() + tokens.expires_in * 1000 });
        this.sessions.get(id)?.abort(); this.sessions.delete(id);
        this.finish(attempt, 'complete', 'ChatGPT 授权已保存，可以选择模型。');
      });
    } catch { this.finish(attempt, 'failed', query.has('error') ? '授权未完成。可重新登录并在官方页面确认权限。' : '授权校验或保存未完成，请检查网络后重新登录。'); }
  }
  private finish(attempt: Attempt, phase: ChatGptOAuthSnapshot['phase'], message: string) {
    if (this.attempt !== attempt) return;
    attempt.controller.abort(); attempt.close?.(); clearTimeout(attempt.timer);
    this.attempt = undefined; this.phase = phase; this.message = message;
  }
  private exclusive<T>(work: () => Promise<T>) { const result = this.queue.then(work, work); this.queue = result.then(() => undefined, () => undefined); return result; }
  async authorized(id: string) {
    return this.exclusive(async () => {
      if (this.disposed) throw new Error('CHATGPT_CLOSED');
      const account = (await this.store.accounts()).find(a => a.id === id);
      let saved = account?.connected ? await this.store.session(id) : undefined;
      if (!account || !saved) throw new Error('CHATGPT_LOGIN_REQUIRED');
      if (saved.expiresAt < Date.now() + 60000) {
        if (!saved.tokens.refresh_token) throw new Error('CHATGPT_LOGIN_REQUIRED');
        const raw = await chatGptJson(this.fetcher, CHATGPT_TOKEN_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'refresh_token', client_id: account.clientId, refresh_token: saved.tokens.refresh_token, resource: CHATGPT_RESOURCE }).toString() });
        const fresh = chatGptTokensSchema.parse(raw);
        if (fresh.id_token) { const identity = await validateChatGptIdentity(fresh.id_token, account.clientId, undefined, this.fetcher); if (identity.subject !== account.subject) throw new Error('CHATGPT_IDENTITY_CHANGED'); }
        const scopes = fresh.scope === undefined ? saved.scopes : fresh.scope.split(/\s+/);
        if (!requiredScopes.every(s => scopes.includes(s))) throw new Error('CHATGPT_LOGIN_REQUIRED');
        saved = { tokens: { ...saved.tokens, ...fresh, refresh_token: fresh.refresh_token ?? saved.tokens.refresh_token, id_token: fresh.id_token ?? saved.tokens.id_token }, scopes, expiresAt: Date.now() + fresh.expires_in * 1000 } satisfies ChatGptSession;
        await this.store.save(account, saved);
      }
      if (this.disposed) throw new Error('CHATGPT_CLOSED');
      let controller = this.sessions.get(id); if (!controller) { controller = new AbortController(); this.sessions.set(id, controller); }
      const signal = controller.signal;
      const fetcher: typeof fetch = (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        if (signal.aborted || url.origin !== 'https://api.openai.com' || !['/v1/models', '/v1/responses'].includes(url.pathname) || url.search || url.hash || url.username || url.password) return Promise.reject(new Error('CHATGPT_REQUEST_REJECTED'));
        return this.fetcher(input, { ...init, redirect: 'error', signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]) });
      };
      return { apiKey: saved.tokens.access_token, fetcher };
    });
  }
  async models(id: string): Promise<ApiModelSummary[]> {
    const options = await this.authorized(id);
    const data = await chatGptJson(options.fetcher, `${CHATGPT_API_ENDPOINT}/models`, { headers: { Authorization: `Bearer ${options.apiKey}` } });
    if (!data || typeof data !== 'object' || !('models' in data) || !Array.isArray(data.models)) throw new Error('CHATGPT_MODELS_INVALID');
    return data.models.filter(m => m && m.visibility === 'list' && typeof m.slug === 'string').map(m => ({ id: m.slug, ownedBy: typeof m.display_name === 'string' ? m.display_name : 'ChatGPT' }));
  }
  async signOut(id: string) {
    if (this.attempt?.account?.id === id) await this.cancel();
    this.sessions.get(id)?.abort(); this.sessions.delete(id);
    await this.exclusive(async () => {
      this.sessions.get(id)?.abort(); this.sessions.delete(id);
      const account = (await this.store.accounts()).find(a => a.id === id); if (!account) throw new Error('CHATGPT_ACCOUNT_INVALID');
      const saved = await this.store.session(id); let confirmed = !saved?.tokens.refresh_token;
      if (saved?.tokens.refresh_token) {
        try {
          const discovery = await chatGptJson(this.fetcher, `${CHATGPT_ISSUER}/.well-known/openid-configuration`);
          const endpoint = discovery && typeof discovery === 'object' && 'revocation_endpoint' in discovery ? discovery.revocation_endpoint : undefined;
          if (typeof endpoint !== 'string' || new URL(endpoint).origin !== CHATGPT_ISSUER) throw new Error('REVOCATION_INVALID');
          const response = await this.fetcher(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: saved.tokens.refresh_token, token_type_hint: 'refresh_token', client_id: account.clientId }).toString() });
          confirmed = response.status === 200; await response.body?.cancel();
        } catch { confirmed = false; }
      }
      await this.store.save(account);
      this.message = confirmed ? '已退出此账号。' : '本机已退出，未能确认远端撤销。请在 ChatGPT 设置中断开星丛。';
    });
    return this.status();
  }
  dispose() { this.disposed = true; if (this.attempt) this.finish(this.attempt, 'cancelled', '已取消登录。'); for (const c of this.sessions.values()) c.abort(); this.sessions.clear(); }
}
