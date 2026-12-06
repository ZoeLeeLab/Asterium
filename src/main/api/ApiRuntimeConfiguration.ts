import type { ApiPartnerConnection } from '../../shared/agentProtocol';
import { apiModelSettingsSchema, apiRequestSettingsSchema } from '../../shared/apiConnections';
import type { CredentialStore } from '../security/CredentialStore';
import { CHATGPT_API_ENDPOINT, isChatGptOAuthReference } from '../../shared/chatGptOAuth';
import type { ChatGptOAuthService } from '../oauth/ChatGptOAuthService';
export function createApiRuntimeConfiguration(credentials: Pick<CredentialStore, 'get'>, oauth?: Pick<ChatGptOAuthService, 'authorized'>) {
  async function configuredApiOptions(connection: ApiPartnerConnection, keyOverride?: string) {
    const requestSettings = connection.requestSettings ? apiRequestSettingsSchema.parse(connection.requestSettings) : undefined;
    const modelSettings = connection.modelSettings ? apiModelSettingsSchema.parse(connection.modelSettings) : undefined;
    if (isChatGptOAuthReference(connection.credentialRef)) {
      if (!oauth || keyOverride || connection.provider !== 'responses' || connection.endpoint !== CHATGPT_API_ENDPOINT || (requestSettings && Object.keys(requestSettings).length)) throw new Error('CHATGPT_CONNECTION_INVALID');
      return { ...await oauth.authorized(connection.credentialRef), chatGptPlan: true, requestSettings, modelSettings, headers: {} as Record<string, string> };
    }
    const apiKey = requestSettings?.auth === 'none' ? '' : keyOverride || await credentials.get(connection.credentialRef);
    if (apiKey === undefined) throw new Error('API_CREDENTIAL_REQUIRED');
    const headers: Record<string, string> = {};
    for (const header of requestSettings?.headers ?? []) {
      const secret = await credentials.get(header.credentialRef);
      if (secret === undefined) throw new Error('API_HEADER_CREDENTIAL_REQUIRED');
      headers[header.name] = secret;
    }
    return { apiKey, requestSettings, modelSettings, headers };
  }
  return configuredApiOptions;
}

export function isAttachmentCapabilities(value: unknown) {
  return isRecord(value)
    && typeof value.supportsImageInput === 'boolean'
    && Array.isArray(value.acceptedMimeTypes)
    && value.acceptedMimeTypes.every((item) => typeof item === 'string' && item === item.trim().toLocaleLowerCase() && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(item))
    && Number.isSafeInteger(value.maxImageBytes) && Number(value.maxImageBytes) >= 0
    && ['local_path', 'native_multimodal', 'metadata_only'].includes(String(value.attachmentTransport));
}

export function resolveApiAttachmentCapabilities(connection: ApiPartnerConnection) {
  const defaults = {
    supportsImageInput: false,
    acceptedMimeTypes: [] as string[],
    maxImageBytes: 0,
    attachmentTransport: 'metadata_only' as const,
  };
  const requested = connection.attachmentCapabilities ?? defaults;
  if (!isAttachmentCapabilities(requested)) throw new Error('INVALID_ATTACHMENT_CAPABILITIES');
  if (requested.attachmentTransport === 'local_path') throw new Error('API_ATTACHMENT_TRANSPORT_NOT_IMPLEMENTED');
  return { ...requested, acceptedMimeTypes: [...new Set(requested.acceptedMimeTypes)] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
