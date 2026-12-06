// @vitest-environment node
import { mkdtemp, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { testRm as rm } from '../helpers/autoTest.mjs';
import { ChatGptOAuthStore } from '../../src/main/oauth/ChatGptOAuthStore';
import { ChatGptOAuthService } from '../../src/main/oauth/ChatGptOAuthService';
import { CredentialStore, OAUTH_CREDENTIAL_PREFIX } from '../../src/main/security/CredentialStore';
import { createApiRuntimeConfiguration } from '../../src/main/api/ApiRuntimeConfiguration';
import { apiServiceSchema } from '../../src/shared/apiConnections';
import { CHATGPT_API_ENDPOINT, chatGptOAuthService } from '../../src/shared/chatGptOAuth';
import { CHATGPT_ISSUER } from '../../src/main/oauth/chatGptOidc';

let keys: Awaited<ReturnType<typeof generateKeyPair>>, jwk: Awaited<ReturnType<typeof exportJWK>>;
beforeAll(async () => { keys = await generateKeyPair('RS256'); jwk = { ...await exportJWK(keys.publicKey), kid: 'fixture-key' }; });
const directories: string[] = [], services: ChatGptOAuthService[] = [];
afterEach(async () => { for (const service of services.splice(0)) service.dispose(); await Promise.all(directories.splice(0).map(p => rm(p, { recursive: true, force: true }))); });

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'asterium-oauth-')); directories.push(directory);
  const credentials = new CredentialStore(path.join(directory, 'vault.json'), { isEncryptionAvailable: () => true, encryptString: v => Buffer.from(v), decryptString: v => v.toString() });
  const store = new ChatGptOAuthStore(path.join(directory, 'accounts.json'), credentials.forNamespace(OAUTH_CREDENTIAL_PREFIX));
  let authorization: URL, subject = 'fixture-sub', clientId = 'oaiapp_fixture', nonceOverride: string | undefined, expiry = 3600, scopes = 'openid resource.invoke chatgpt.tokens.use.direct';
  let refreshes = 0;
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/jwks.json')) return Response.json({ keys: [jwk] });
    if (url.endsWith('/oauth/token')) {
      const form = new URLSearchParams(init?.body as string);
      if (form.get('grant_type') === 'refresh_token') { refreshes++; return Response.json({ access_token: 'fixture-refreshed', refresh_token: 'fixture-rotated', token_type: 'Bearer', expires_in: 3600 }); }
      expect(form.get('client_id')).toBe(clientId);
      expect(form.get('redirect_uri')).toBe(authorization.searchParams.get('redirect_uri'));
      const id_token = await new SignJWT({ nonce: nonceOverride ?? authorization.searchParams.get('nonce'), email: 'fixture@example.invalid' }).setSubject(subject).setIssuer(CHATGPT_ISSUER).setAudience(clientId).setIssuedAt().setExpirationTime('1h').setProtectedHeader({ alg: 'RS256', kid: 'fixture-key' }).sign(keys.privateKey);
      return Response.json({ access_token: 'fixture-access', refresh_token: 'fixture-refresh', id_token, token_type: 'Bearer', expires_in: expiry, scope: scopes });
    }
    if (url.endsWith('/v1/models')) return Response.json({ models: [{ slug: 'fixture-visible', display_name: 'Visible', visibility: 'list' }, { slug: 'fixture-hidden', visibility: 'hide' }] });
    if (url.endsWith('/openid-configuration')) return Response.json({ revocation_endpoint: `${CHATGPT_ISSUER}/revoke` });
    if (url.endsWith('/revoke')) return new Response(null, { status: 200 });
    throw new Error('UNEXPECTED_FIXTURE_REQUEST');
  });
  const service = new ChatGptOAuthService(store, async url => { authorization = new URL(url); }, fetcher); services.push(service);
  const callback = async (state?: string, extra: Record<string, string> = {}) => {
    const url = new URL(authorization.searchParams.get('redirect_uri')!);
    url.search = new URLSearchParams({ code: 'fixture-code', client_id: clientId, state: state ?? authorization.searchParams.get('state')!, ...extra }).toString();
    return fetch(url, { redirect: 'error' });
  };
  const login = async (id?: string) => { await service.begin(id); await callback(); await vi.waitFor(async () => expect((await service.status()).phase).toBe('complete')); return (await service.status()).accounts.at(-1)!; };
  return { directory, credentials, store, service, fetcher, login, callback, url: () => authorization, refreshes: () => refreshes,
    identity: (sub: string, client: string) => { subject = sub; clientId = client; }, expiry: (value: number) => { expiry = value; }, nonce: (value: string) => { nonceOverride = value; }, scopes: (value: string) => { scopes = value; } };
}

it('validates loopback state before exchange, uses PKCE and persists a stable isolated host', async () => {
  const f = await fixture(); await f.service.begin();
  const url = f.url();
  expect(url.origin).toBe(CHATGPT_ISSUER); expect(url.searchParams.get('client_id')).toBe('dynamic_agent_client');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256'); expect(url.searchParams.get('agent_name_hint')).toBe('Asterium');
  expect((await f.callback('wrong')).status).toBe(400); expect(f.fetcher).not.toHaveBeenCalled();
  await f.callback(); await vi.waitFor(async () => expect((await f.service.status()).phase).toBe('complete'));
  const account = (await f.service.status()).accounts[0];
  expect(JSON.stringify(await f.service.status())).not.toMatch(/access_token|refresh_token|fixture-access|fixture-refresh/);
  expect(await readFile(path.join(f.directory, 'accounts.json'), 'utf8')).not.toContain('fixture-access');
  await expect(f.credentials.get(`oauth-session-${account.id}`)).rejects.toThrow('RESERVED');
  await expect(f.credentials.save('overwrite', account.id)).rejects.toThrow('RESERVED');
  await f.service.begin(account.id);
  expect(f.url().searchParams.get('ext_agent_host_id')).toBe(url.searchParams.get('ext_agent_host_id'));
  expect(f.url().searchParams.get('client_id')).toBe('oaiapp_fixture'); expect(f.url().searchParams.has('agent_name_hint')).toBe(false);
  await f.service.cancel();
  await expect(f.callback()).rejects.toThrow();
});

it('rejects nonce and scope failures without saving an account', async () => {
  const f = await fixture(); f.nonce('wrong'); await f.service.begin(); await f.callback();
  await vi.waitFor(async () => expect((await f.service.status()).phase).toBe('failed'));
  expect((await f.service.status()).accounts).toEqual([]);
  const g = await fixture(); g.scopes('openid email'); await g.service.begin(); await g.callback();
  await vi.waitFor(async () => expect((await g.service.status()).phase).toBe('failed'));
  expect((await g.service.status()).accounts).toEqual([]);
});

it('keeps registrations separate and rejects a different account on reauthorization', async () => {
  const f = await fixture(); const one = await f.login(); f.identity('fixture-two', 'oaiapp_two'); const two = await f.login();
  expect((await f.service.status()).accounts).toHaveLength(2); expect(two.id).not.toBe(one.id);
  f.identity('different-subject', 'oaiapp_fixture'); await f.service.begin(one.id); await f.callback();
  await vi.waitFor(async () => expect((await f.service.status()).phase).toBe('failed'));
  expect((await f.store.session(one.id))?.tokens.access_token).toBe('fixture-access');
});

it('serializes rotating refresh, uses the account catalog, blocks arbitrary endpoints and aborts after sign-out', async () => {
  const f = await fixture(); f.expiry(1); const account = await f.login();
  const options = await Promise.all([f.service.authorized(account.id), f.service.authorized(account.id)]);
  expect(f.refreshes()).toBe(1); expect(options[0].apiKey).toBe('fixture-refreshed');
  expect((await f.store.session(account.id))?.tokens.refresh_token).toBe('fixture-rotated');
  expect(await f.service.models(account.id)).toEqual([{ id: 'fixture-visible', ownedBy: 'Visible' }]);
  await expect(options[0].fetcher('https://fixture.invalid/v1/responses')).rejects.toThrow('REJECTED');
  const configuration = createApiRuntimeConfiguration(f.credentials, f.service);
  const base = { provider: 'responses' as const, endpoint: CHATGPT_API_ENDPOINT, model: 'fixture-visible', credentialRef: account.id };
  expect(await configuration(base)).toMatchObject({ chatGptPlan: true, apiKey: 'fixture-refreshed' });
  await expect(configuration({ ...base, endpoint: 'https://fixture.invalid/v1' })).rejects.toThrow('CONNECTION_INVALID');
  expect(apiServiceSchema.safeParse({ ...chatGptOAuthService(account), settings: { path: 'https://fixture.invalid' } }).success).toBe(false);
  await f.service.signOut(account.id);
  await expect(options[0].fetcher(`${CHATGPT_API_ENDPOINT}/models`)).rejects.toThrow('REJECTED');
  await expect(f.service.authorized(account.id)).rejects.toThrow('LOGIN_REQUIRED');
  expect(await f.store.session(account.id)).toBeUndefined();
  await f.service.begin(account.id); expect(f.url().searchParams.get('client_id')).toBe('oaiapp_fixture');
});
