import { createLocalJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';

export const CHATGPT_ISSUER = 'https://auth.openai.com';
export const CHATGPT_TOKEN_ENDPOINT = `${CHATGPT_ISSUER}/api/accounts/oauth/token`;
export const CHATGPT_AUTHORIZE_ENDPOINT = `${CHATGPT_ISSUER}/api/accounts/authorize`;
export const CHATGPT_RESOURCE = 'https://api.openai.com/v1';
export const chatGptTokensSchema = z.object({
  access_token: z.string().min(1).max(65536), refresh_token: z.string().min(1).max(65536).optional(),
  id_token: z.string().min(1).max(65536).optional(), token_type: z.string().regex(/^Bearer$/i),
  expires_in: z.number().int().positive().max(86400 * 365), scope: z.string().max(4096).optional(),
});
export type ChatGptTokens = z.infer<typeof chatGptTokensSchema>;

export async function chatGptJson(fetcher: typeof fetch, url: string, init?: RequestInit) {
  const response = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(20000), ...(init?.signal ? [init.signal] : [])]) });
  if (!response.ok) { await response.body?.cancel(); throw new Error(`CHATGPT_HTTP_${response.status}`); }
  const text = await response.text();
  if (text.length > 1024 * 1024) throw new Error('CHATGPT_RESPONSE_TOO_LARGE');
  return JSON.parse(text) as unknown;
}

export async function validateChatGptIdentity(token: string, clientId: string, nonce: string | undefined, fetcher: typeof fetch) {
  const keys = await chatGptJson(fetcher, `${CHATGPT_ISSUER}/.well-known/jwks.json`);
  const { payload } = await jwtVerify(token, createLocalJWKSet(keys as Parameters<typeof createLocalJWKSet>[0]), {
    issuer: CHATGPT_ISSUER, audience: clientId, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat', ...(nonce ? ['nonce'] : [])],
    maxTokenAge: '1h', clockTolerance: 30,
  });
  if (!payload.sub || (nonce && payload.nonce !== nonce) || (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId)) throw new Error('CHATGPT_IDENTITY_INVALID');
  return { subject: payload.sub, email: typeof payload.email === 'string' ? payload.email.slice(0, 200) : undefined };
}
