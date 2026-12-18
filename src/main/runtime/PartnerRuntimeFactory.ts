import type { ApiPartnerConnection, AttachmentCapabilities, SendMessageCommand } from '../../shared/agentProtocol';
import { AdapterHost } from '../AdapterHost';
import { ApiAgentSessionStore } from '../api/ApiAgentSessionStore';
import { ApiAgentTools } from '../api/ApiAgentTools';
import type { ApiExtensionStore } from '../api/ApiExtensionStore';
import type { McpConnectionManager } from '../api/extensions/McpConnectionManager';
import { ApiMcpSession } from '../api/extensions/ApiMcpSession';
import { ApiMcpInstaller } from '../api/extensions/ApiMcpInstaller';
import { ApiSkillSession } from '../api/extensions/ApiSkillSession';
import { SkillPackageLoader } from '../api/extensions/SkillPackageLoader';
import type { ExtensionLaunchBackend } from '../api/extensions/ExtensionLaunchBackend';
import { SkillScriptRunner } from '../api/extensions/SkillScriptRunner';
import { executionGatewayFor, nativeExecutionGateway } from '../execution/ExecutionGateway';
import type { ApiProviderRegistry } from '../api/ApiProviderRegistry';
import { ApiWebTools } from '../api/ApiWebTools';
import { ApiPartnerAdapter } from '../adapters/ApiPartnerAdapter';
import { AntigravityAdapter } from '../adapters/AntigravityAdapter';
import { ClaudeCodeAdapter } from '../adapters/ClaudeCodeAdapter';
import { CodexCliAdapter } from '../adapters/CodexCliAdapter';
import { CyberBossBridgeClient } from '../adapters/CyberBossBridgeClient';
import { ExistingThreadAdapter } from '../adapters/ExistingThreadAdapter';
import type { AsteriumRuntimeToolController } from '../adapters/PartnerAdapter';
import type { BridgeCursorStore } from '../security/BridgeCursorStore';
import type { ConversationAttachmentStore } from '../security/ConversationAttachmentStore';
import type { CredentialStore } from '../security/CredentialStore';

export interface ApiRuntimeRequest {
  chatGptPlan?: boolean;
  fetcher?: typeof fetch;
  command: SendMessageCommand;
  provider: ApiPartnerConnection['provider'];
  endpoint: string;
  model: string;
  apiKey: string;
  bindingKey?: string;
  toolsEnabled?: boolean;
  requestSettings?: ApiPartnerConnection['requestSettings'];
  modelSettings?: ApiPartnerConnection['modelSettings'];
  headers?: Record<string, string>;
  thinkingMode: 'auto' | 'enabled' | 'disabled';
  reasoningEffort: 'low' | 'high' | 'max';
  primaryDirectory?: string;
  additionalDirectories: string[];
  attachmentCapabilities: AttachmentCapabilities;
  runtimeTools: AsteriumRuntimeToolController;
}

export interface ExistingThreadRuntimeRequest {
  partnerId: string;
  credentialRef: string;
  serviceUrl: string;
  threadId: string;
}

export interface LocalRuntimeRequest {
  adapterType: import('../../shared/agentProtocol').LocalCliAdapterType;
  antigravityData?: { proxy?: string };
  adapterKey: string;
  executablePath: string;
  partnerRoot: string;
  additionalDirectories: string[];
  runtimeTools?: AsteriumRuntimeToolController;
  /** The caller configures a reused adapter only after acquiring its writer lease. */
  deferRuntimeConfiguration?: boolean;
  importedCodexThread?: boolean;
}

export interface PartnerRuntimeFactoryOptions {
  host: AdapterHost;
  credentials: CredentialStore;
  bridgeCursors: BridgeCursorStore;
  apiSessions: ApiAgentSessionStore;
  attachments: ConversationAttachmentStore;
  braveApiKey: () => Promise<string | undefined>;
  protectedRoots: string[];
  apiProviders: ApiProviderRegistry;
  apiExtensions?: ApiExtensionStore;
  mcpConnections?: McpConnectionManager;
  extensionLaunchBackend?: ExtensionLaunchBackend;
}

export class PartnerRuntimeFactory {
  constructor(private readonly options: PartnerRuntimeFactoryOptions) {}

  createApi(request: ApiRuntimeRequest) {
    const providerDefinition = this.options.apiProviders.require(request.provider);
    const referenceIds = new Set(request.command.attachments?.filter(item => item.localReference).map(item => item.id));
    const attachmentReader = {
      conversationId: request.command.conversationId,
      pathFor: (attachmentId: string, conversationId: string) => this.options.attachments.pathFor(attachmentId, conversationId),
      inspect: (attachmentId: string, conversationId: string) => this.options.attachments.inspect(attachmentId, conversationId),
      referencePathFor: (attachmentId: string) => {
        if (!referenceIds.has(attachmentId)) throw new Error('ATTACHMENT_REFERENCE_SCOPE_INVALID');
        return this.options.attachments.referencePathFor(attachmentId, request.command.conversationId, this.options.protectedRoots);
      },
    };
    const tools = new ApiAgentTools(request.primaryDirectory, request.additionalDirectories, attachmentReader,
      request.runtimeTools, new ApiWebTools({ braveApiKey: this.options.braveApiKey }), this.options.protectedRoots,
      this.options.extensionLaunchBackend ? executionGatewayFor(this.options.extensionLaunchBackend) : nativeExecutionGateway, request.command);
    return new ApiPartnerAdapter({
      providerDefinition,
      endpoint: request.endpoint,
      model: request.model,
      apiKey: request.apiKey,
      chatGptPlan: request.chatGptPlan,
      fetcher: request.fetcher,
      bindingKey: request.bindingKey,
      toolsEnabled: request.toolsEnabled,
      requestSettings: request.requestSettings,
      modelSettings: request.modelSettings,
      headers: request.headers,
      thinkingMode: request.thinkingMode,
      reasoningEffort: request.reasoningEffort,
      sessionStore: this.options.apiSessions,
      tools,
      mcpInstaller: this.options.apiExtensions && this.options.mcpConnections ? new ApiMcpInstaller(this.options.apiExtensions,
        request.command, request.runtimeTools, tools, this.options.protectedRoots) : undefined,
      skillSession: this.options.apiExtensions ? new ApiSkillSession(this.options.apiExtensions,
        new SkillPackageLoader(this.options.apiExtensions, this.options.protectedRoots), request.command,
        this.options.extensionLaunchBackend ? { runner: new SkillScriptRunner(this.options.extensionLaunchBackend), runtimeTools: request.runtimeTools, tools, cwd: request.primaryDirectory } : undefined) : undefined,
      mcpSession: this.options.apiExtensions && this.options.mcpConnections
        ? new ApiMcpSession(this.options.apiExtensions, this.options.mcpConnections, request.command, request.runtimeTools, tools) : undefined,
      attachmentReader,
      attachmentCapabilities: request.attachmentCapabilities,
    });
  }

  async getExisting(request: ExistingThreadRuntimeRequest, onReply?: ConstructorParameters<typeof ExistingThreadAdapter>[2], onUserTurn?: ConstructorParameters<typeof ExistingThreadAdapter>[4]) {
    const adapterKey = `existing_thread:${request.partnerId}:${request.credentialRef}:${request.threadId}`;
    let adapter = this.options.host.get(adapterKey);
    if (adapter) return adapter;
    const secret = await this.options.credentials.get(request.credentialRef);
    if (!secret) throw new Error('CYBERBOSS_CREDENTIAL_REQUIRED');
    const cursorKey = `${request.partnerId}:messages`;
    const client = new CyberBossBridgeClient({
      serviceUrl: request.serviceUrl,
      secret,
      initialLastEventId: await this.options.bridgeCursors.get(cursorKey),
      onLastEventId: (eventId) => { void this.options.bridgeCursors.set(cursorKey, eventId); },
    });
    adapter = new ExistingThreadAdapter(client, request.threadId, onReply, async (id, conversationId, messageId) => {
      try {
        const attachment = await this.options.attachments.inspect(id, conversationId);
        if (!attachment.sends.some(send => send.messageId === messageId)) throw new Error('ATTACHMENT_MESSAGE_MISMATCH');
        return await this.options.attachments.read(id, conversationId);
      } catch {
        throw new Error('CYBERBOSS_CHAT_ATTACHMENT_UNAVAILABLE');
      }
    }, onUserTurn);
    return this.options.host.set(adapterKey, adapter);
  }

  getLocal(request: LocalRuntimeRequest) {
    let adapter = this.options.host.get(request.adapterKey);
    if (adapter) {
      if (!request.deferRuntimeConfiguration) {
        if (request.runtimeTools) adapter.replaceRuntimeTools?.(request.runtimeTools);
        adapter.replaceRuntimeWorkspaceRoots?.(request.additionalDirectories);
      }
      return adapter;
    }
    if (request.adapterType === 'antigravity_acp') {
      if (!request.antigravityData) throw new Error('ANTIGRAVITY_CONFIGURATION_REQUIRED');
      return this.options.host.set(request.adapterKey, new AntigravityAdapter(
        request.executablePath, request.partnerRoot, undefined, request.antigravityData.proxy,
        async (item, command) => {
          const info = await this.options.attachments.inspect(item.id, command.conversationId);
          if (!command.messageId || !info.sends.some(send => send.messageId === command.messageId)) throw new Error('ATTACHMENT_MESSAGE_MISMATCH');
          return info.localReference
            ? this.options.attachments.referencePathFor(item.id, command.conversationId, this.options.protectedRoots)
            : this.options.attachments.pathFor(item.id, command.conversationId);
        }, this.options.protectedRoots, request.additionalDirectories,
      ));
    }
    const resolveAttachment = (attachmentId: string, conversationId: string) => this.options.attachments.pathFor(attachmentId, conversationId);
    adapter = request.adapterType === 'codex_cli'
      ? new CodexCliAdapter(request.executablePath, request.partnerRoot, undefined, request.additionalDirectories, resolveAttachment, request.runtimeTools, this.options.protectedRoots, request.importedCodexThread)
      : new ClaudeCodeAdapter(request.executablePath, request.partnerRoot, undefined, undefined, request.additionalDirectories, resolveAttachment, request.runtimeTools, this.options.protectedRoots);
    return this.options.host.set(request.adapterKey, adapter);
  }

  trackConversation(adapter: import('../adapters/PartnerAdapter').PartnerAdapter, command: Pick<SendMessageCommand, 'partnerId' | 'conversationId'>) {
    this.options.host.trackConversation(command.partnerId, command.conversationId, adapter);
  }
}

export function localRuntimeAdapterKey(input: {
  adapterType: LocalRuntimeRequest['adapterType'];
  runtimeId?: string;
  partnerId: string;
  conversationId: string;
  partnerRoot: string;
  additionalDirectories: string[];
}) {
  const stableIdentity = `${input.adapterType}:${input.runtimeId ?? ''}:${input.partnerId}:${input.conversationId}:${input.partnerRoot}`;
  // A Codex app-server owns the native thread writer. Project membership may
  // change extra roots between turns, so those roots must update in place
  // instead of selecting a second app-server for the same conversation.
  return input.adapterType === 'codex_cli'
    ? stableIdentity
    : `${stableIdentity}:${input.additionalDirectories.slice().sort().join(',')}`;
}
