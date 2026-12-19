import { GroupBridgeAccessStore } from './studio/GroupBridgeAccessStore';
import { GroupBridgeJobStore } from './studio/GroupBridgeJobStore';
import { GroupBridgeService } from './studio/GroupBridgeService';
import { GroupBridgeHost } from './studio/GroupBridgeHost';
import { GroupQueryService } from './studio/GroupQueryService';
import { registerGroupBridgeIpc } from './ipc/groupBridgeIpc';
import { createQQIntegration } from './qq/createQQIntegration';
import { registerQQIpc } from './ipc/qqIpc';
import type { QQService } from './qq/QQService';
import type { QQRuntimeBridge } from './qq/QQRuntimeBridge';
import { registerMailIpc } from './ipc/mailIpc';
import { MailAccountStore } from './mail/MailAccountStore';
import { MailJobStore } from './mail/MailJobStore';
import { MailImapClient } from './mail/MailImapClient';
import { MailParserWorker } from './mail/MailParserWorker';
import { MailService } from './mail/MailService';
import { AntigravitySessionService } from './runtime/AntigravitySessionService';
import { NativeSessionImportService } from './conversation/NativeSessionImportService';
import { CodexRegenerationService } from './conversation/CodexRegenerationService';
import { ClaudeRegenerationService } from './conversation/ClaudeRegenerationService';
import { registerNativeConversationImportIpc } from './ipc/nativeConversationImportIpc';
import os from 'node:os';
import { app, net, safeStorage, session, shell, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';
import { ChatGptOAuthService } from './oauth/ChatGptOAuthService';
import { ChatGptOAuthStore } from './oauth/ChatGptOAuthStore';
import { OAUTH_CREDENTIAL_PREFIX } from './security/CredentialStore';
import { isChatGptOAuthReference } from '../shared/chatGptOAuth';
import { registerChatGptOAuthIpc } from './ipc/chatGptOAuthIpc';
import path from 'node:path';
import type { ExistingThreadConnectionStatus, PartnerWorkspaceState, SendMessageCommand } from '../shared/agentProtocol';
import { DESKTOP_IPC as AGENT_IPC, DESKTOP_INVOKE_CHANNELS } from '../shared/desktopIpc';
import { AdapterHost } from './AdapterHost';
import { ApiAgentSessionStore } from './api/ApiAgentSessionStore';
import { ApiConnectionStore } from './api/ApiConnectionStore';
import { ApiExtensionStore } from './api/ApiExtensionStore';
import { createDefaultApiProviderRegistry } from './api/ApiProviderRegistry';
import { createApiRuntimeConfiguration, isAttachmentCapabilities } from './api/ApiRuntimeConfiguration';
import { McpConnectionManager } from './api/extensions/McpConnectionManager';
import { McpManagementWorkspace } from './api/extensions/McpManagementWorkspace';
import { AutomationConfirmations } from './automation/AutomationConfirmations';
import { createAutomationExecutionBridge } from './automation/AutomationExecutionBridge';
import type { AutomationRuntime } from './automation/AutomationRuntime';
import type { AutomationScheduler } from './automation/AutomationScheduler';
import { AutomationService } from './automation/AutomationService';
import { AutomationStore } from './automation/AutomationStore';
import { createAutomationTargetPolicy } from './automation/AutomationTargetPolicy';
import { ConversationDeletionService } from './conversation/ConversationDeletionService';
import { ConversationDeletionStore } from './conversation/ConversationDeletionStore';
import { ConversationLifecycleService } from './conversation/ConversationLifecycleService';
import { SingleChatHistoryStore } from './conversation/SingleChatHistoryStore';
import { SingleChatMessageStore } from './conversation/SingleChatMessageStore';
import { createDiaryGeneration } from './diary/DiaryGenerators';
import { PartnerDiaryCatalog } from './diary/PartnerDiaryCatalog';
import { PartnerDiaryScheduler } from './diary/PartnerDiaryScheduler';
import { PartnerDiaryService } from './diary/PartnerDiaryService';
import { PartnerDiarySettingsStore } from './diary/PartnerDiarySettingsStore';
import { ExecutionBackendRouter } from './execution/ExecutionBackendRouter';
import { SandboxExtensionLaunchBackend } from './execution/SandboxExtensionLaunchBackend';
import { WindowsSandboxProcess } from './execution/WindowsSandboxProcess';
import { registerApiConnectionProbeIpc } from './ipc/apiConnectionProbeIpc';
import { registerApiConnectionsIpc, registerApiCredentialIpc, registerApiModelListIpc } from './ipc/apiConnectionsIpc';
import { registerAppUpdateIpc } from './ipc/appUpdateIpc';
import { registerArtifactIpc } from './ipc/artifactIpc';
import { registerAttachmentAccessIpc, registerAttachmentMaintenanceIpc, registerAttachmentSelectionIpc } from './ipc/attachmentIpc';
import { registerAutomationIpc } from './ipc/automationIpc';
import { registerClaudeSessionImportIpc } from './ipc/claudeSessionImportIpc';
import { registerConversationHistoryIpc } from './ipc/conversationHistoryIpc';
import { registerDelegationIpc } from './ipc/delegationIpc';
import { registerDesktopNavigationIpc } from './ipc/desktopNavigationIpc';
import { registerExistingThreadIpc } from './ipc/existingThreadIpc';
import { registerPartnerToolsIpc } from './ipc/partnerToolsIpc';
import { ExternalPartnerPairingService } from './runtime/ExternalPartnerPairingService';
import { registerExternalThreadIpc } from './ipc/externalThreadIpc';
import { createExternalThreadService } from './runtime/ExternalThreadService';
import { registerExtensionsIpc } from './ipc/extensionsIpc';
import { registerGeneralSettingsIpc } from './ipc/generalSettingsIpc';
import { registerAntigravityIpc } from './ipc/antigravityIpc';
import { AntigravityInstallation } from './runtime/AntigravityInstallation';
import { AntigravityModelService } from './runtime/AntigravityModelService';
import { registerCodexRuntimeQueryIpc, registerLocalRuntimeDetectionIpc } from './ipc/localRuntimeIpc';
import { registerMemoryArchiveIpc } from './ipc/memoryArchiveIpc';
import { registerMemoryBackupExportIpc, registerMemoryBackupImportIpc } from './ipc/memoryBackupIpc';
import { registerMemoryFallbackModelListIpc, registerMemoryFallbackSettingsIpc } from './ipc/memoryFallbackIpc';
import { registerMemoryImportIpc } from './ipc/memoryImportIpc';
import { registerNativeSessionHistoryIpc, registerNativeSessionImportIpc, registerNativeSessionLifecycleIpc, registerNativeSingleBindingIpc } from './ipc/nativeSessionIpc';
import { CodexThreadLifecycleService } from './conversation/CodexThreadLifecycleService';
import { registerPartnerDiaryIpc } from './ipc/partnerDiaryIpc';
import { registerFeatherBoxIpc } from './ipc/featherBoxIpc';
import { FeatherBoxStore } from './featherBox/FeatherBoxStore';
import { registerPartnerWorkspaceIpc } from './ipc/partnerWorkspaceIpc';
import { registerConversationWorkspaceIpc } from './ipc/conversationWorkspaceIpc';
import { ConversationWorkspaceService } from './conversation/ConversationWorkspaceService';
import { registerPartnerProfileIpc, registerPartnerProfileRefreshIpc, registerProfileDirectoryIpc, registerUserProfileIpc } from './ipc/profileIpc';
import { registerPartnerBundleIpc } from './ipc/partnerBundleIpc';
import { PartnerBundleService } from './partner/PartnerBundleService';
import { SkillPackageLoader } from './api/extensions/SkillPackageLoader';
import { registerProjectFileDeletionIpc, registerProjectFileOpenIpc, registerProjectFileQueryIpc } from './ipc/projectFilesIpc';
import { registerProjectLifecycleIpc, registerProjectManagementIpc } from './ipc/projectIpc';
import { registerProjectNotebookIpc } from './ipc/projectNotebookIpc';
import { registerProjectRoleIpc } from './ipc/projectRoleIpc';
import { registerProjectRunChangesIpc } from './ipc/projectRunChangesIpc';
import { registerProjectTaskExecutionIpc } from './ipc/projectTaskExecutionIpc';
import { registerProjectTaskIpc } from './ipc/projectTaskIpc';
import { registerProjectWorkflowGenerationIpc } from './ipc/projectWorkflowGenerationIpc';
import { registerProjectWorkflowMutationIpc, registerProjectWorkflowQueryIpc, registerProjectWorkflowTemplateIpc } from './ipc/projectWorkflowIpc';
import { registerProjectWorkspaceCreationIpc, registerProjectWorkspaceIpc } from './ipc/projectWorkspaceIpc';
import { registerApiMessageIpc, registerLocalMessageIpc, registerRunControlIpc } from './ipc/runInteractionIpc';
import { registerApiSessionDeletionIpc, registerSessionMaintenanceIpc, registerSessionStatusIpc } from './ipc/sessionIpc';
import { registerStorageIpc } from './ipc/storageIpc';
import { registerStudioMcpCredentialIpc, registerStudioMcpHostIpc } from './ipc/studioMcpIpc';
import { registerStudioNoteIpc } from './ipc/studioNoteIpc';
import { registerStudioRoomIpc, registerStudioRoomMaintenanceIpc, registerStudioRoomSyncIpc } from './ipc/studioRoomIpc';
import { registerStudioRoundCancellationIpc, registerStudioRoundIpc } from './ipc/studioRoundIpc';
import { registerStudioWakeIpc } from './ipc/studioWakeIpc';
import { registerWebSearchCredentialIpc } from './ipc/webSearchCredentialIpc';
import { registerWorkspaceGrantRevocationIpc, registerWorkspaceGrantSelectionIpc } from './ipc/workspaceGrantIpc';
import { MemoryImportService } from './memory/MemoryImportService';
import { MemorySourceService } from './memory/MemorySourceService';
import { PartnerMemoryBriefingService } from './memory/PartnerMemoryBriefingService';
import { PartnerMemoryManagementService } from './memory/PartnerMemoryManagementService';
import { PartnerMemoryService } from './memory/PartnerMemoryService';
import { PartnerMemoryToolService } from './memory/PartnerMemoryToolService';
import { SqliteMemoryCutover } from './memory/SqliteMemoryCutover';
import { createMemoryModelConnections, MemoryConsolidation } from './memory/fallback/MemoryConsolidation';
import { singleChatFallbackInputs, studioFallbackInputs } from './memory/fallback/MemoryFallbackInputs';
import { MemoryFallbackInventory } from './memory/fallback/MemoryFallbackInventory';
import { MemoryFallbackJobStore } from './memory/fallback/MemoryFallbackJobStore';
import { MemoryFallbackScheduler } from './memory/fallback/MemoryFallbackScheduler';
import { MemoryFallbackSettingsStore } from './memory/fallback/MemoryFallbackSettingsStore';
import { PartnerProjectNotebookService } from './notebook/PartnerProjectNotebookService';
import { isPartnerProfileSeed, isUserProfileSeed, PartnerProfileService } from './partner/PartnerProfileService';
import { PartnerProfileStore } from './partner/PartnerProfileStore';
import { ArtifactDeliveryService } from './project/ArtifactDeliveryService';
import { ProjectBrowserService } from './project/ProjectBrowserService';
import { ProjectDeletionStore } from './project/ProjectDeletionStore';
import { ProjectDomainStore } from './project/ProjectDomainStore';
import { ProjectExecutionPolicyStore } from './project/ProjectExecutionPolicyStore';
import { ProjectFileDeletionService } from './project/ProjectFileDeletionService';
import { ProjectFileDeliveryCoordinator } from './project/ProjectFileDeliveryCoordinator';
import { ProjectFileStore } from './project/ProjectFileStore';
import { ProjectLifecycleService } from './project/ProjectLifecycleService';
import { ProjectMutationCoordinator } from './project/ProjectMutationCoordinator';
import { ProjectRunChangeRecorder } from './project/ProjectRunChangeRecorder';
import { createProjectStateReconciler } from './project/ProjectTaskOrchestrator';
import { createProjectTaskRuntimeOptions } from './project/ProjectTaskRuntime';
import { createWorkflowGenerationRuntimeOptions } from './project/ProjectWorkflowGenerationRuntime';
import { archivedMarkdownFileName } from './security/localPath';

import { ProjectService } from './project/ProjectService';
import { ProjectTaskExecutionStore } from './project/ProjectTaskExecutionStore';
import { ProjectTaskHandoffValidator } from './project/ProjectTaskHandoffValidator';
import { ProjectTaskOrchestrator } from './project/ProjectTaskOrchestrator';
import { ProjectTaskReviewValidator } from './project/ProjectTaskReviewValidator';
import { ProjectTaskRuntime } from './project/ProjectTaskRuntime';
import { ProjectTransactionStore } from './project/ProjectTransactionStore';
import { ProjectWorkRoleStore } from './project/ProjectWorkRoleStore';
import { ProjectWorkflowGenerationRuntime } from './project/ProjectWorkflowGenerationRuntime';
import { ProjectWorkflowGenerationStore } from './project/ProjectWorkflowGenerationStore';
import { ProjectWorkflowStore } from './project/ProjectWorkflowStore';
import { ProjectWorkflowTemplateStore } from './project/ProjectWorkflowTemplateStore';
import { ProjectWorkspaceStore } from './project/ProjectWorkspaceStore';
import { ContextHandoffService } from './runtime/ContextHandoffService';
import { createDelegationRuntimeBridge, type DelegationConversationRuntime } from './runtime/DelegationConversationRuntime';
import { createDelegationExecutor } from './runtime/DelegationExecutor';
import type { ExtractDelegationDocument } from './runtime/DelegationDocuments';
import type { DelegationResultDelivery } from './runtime/DelegationResultDelivery';
import { createDelegationToolHandler } from './runtime/DelegationToolHandler';
import { createExistingThreadEvents, createExistingThreadService } from './runtime/ExistingThreadService';
import { ExternalPartnerTools } from './runtime/ExternalPartnerTools';
import { ExistingThreadWatchRegistry } from './runtime/ExistingThreadWatchRegistry';
import { createLegacyRunPath } from './runtime/LegacyRunPath';
import { createLocalRuntimeResolver } from './runtime/LocalRuntimeResolver';
import { createMessageRuntime } from './runtime/MessageRuntime';
import { PartnerDelegation } from './runtime/PartnerDelegation';
import { PartnerRuntimeFactory } from './runtime/PartnerRuntimeFactory';
import { PartnerRuntimePort } from './runtime/PartnerRuntimePort';
import { RunCoordinator } from './runtime/RunCoordinator';
import { createRuntimeEventBridge } from './runtime/RuntimeEventBridge';
import { createRuntimeRunHooks } from './runtime/RuntimeRunHooks';
import { createRuntimeToolBindings } from './runtime/RuntimeToolBindings';
import { SessionBootstrapRecorder } from './runtime/SessionBootstrapRecorder';
import { SessionBootstrapService } from './runtime/SessionBootstrapService';
import { SessionCommandService } from './runtime/SessionCommandService';
import { createSessionMaintenanceRuntime } from './runtime/SessionMaintenanceRuntime';
import { WriterLeaseCoordinator } from './runtime/WriterLeaseCoordinator';
import { ArtifactRegistry } from './security/ArtifactRegistry';
import { BridgeCursorStore } from './security/BridgeCursorStore';
import { ConversationAttachmentStore } from './security/ConversationAttachmentStore';
import { API_EXTENSION_CREDENTIAL_PREFIX, MAIL_CREDENTIAL_PREFIX, CredentialStore } from './security/CredentialStore';
import { PartnerWorkspaceStore } from './security/PartnerWorkspaceStore';
import { WorkspaceGrantStore } from './security/WorkspaceGrantStore';
import type { AppUpdateService } from './settings/AppUpdateService';
import type { DesktopNotifications } from './settings/DesktopNotifications';
import { GeneralSettingsStore } from './settings/GeneralSettingsStore';
import { validateProjectDirectory } from './settings/projectDirectory';
import { NativeThreadBindingStore } from './studio/NativeThreadBindingStore';
import { StudioAttachments } from './studio/StudioAttachments';
import { StudioMcpAccessStore } from './studio/StudioMcpAccessStore';
import { StudioMcpHost } from './studio/StudioMcpHost';
import { StudioMcpService } from './studio/StudioMcpService';
import { StudioNoteStore } from './studio/StudioNoteStore';
import { StudioOrchestrator } from './studio/StudioOrchestrator';
import { StudioRoomStore } from './studio/StudioRoomStore';
import { StudioRuntimeCatalog } from './studio/StudioRuntimeCatalog';
import { createStudioTurnRuntime, isStudioRoomMetadata } from './studio/StudioTurnRuntime';
import { StudioWakeControlService } from './studio/StudioWakeControlService';
import { StudioWakeEventStore } from './studio/StudioWakeEventStore';
import { StudioWakeEvents } from './studio/StudioWakeEvents';

export { AGENT_IPC };

const BRAVE_SEARCH_CREDENTIAL_REF = 'asterium-web-search-brave';

export function registerAgentIpc(ipcMain: IpcMain, getWindow: () => BrowserWindow | null, options: { generalSettings?: GeneralSettingsStore; notifications?: DesktopNotifications; previewNotification?: () => void; updates?: AppUpdateService; environment?: import('../shared/runtimeEnvironment').RuntimeEnvironment; extractDelegationDocument?: ExtractDelegationDocument } = {}) {
  const useLegacyRunPath = process.env.ASTERIUM_USE_LEGACY_RUN_PATH === '1';
  const restoreBackgroundServices = options.environment?.restoreBackgroundServices ?? true;
  const notifications = options.notifications;
  const generalSettings = options.generalSettings ?? new GeneralSettingsStore(() => path.join(app.getPath('userData'), 'general-settings.v1.json'));
  const grants = new Map<string, string>();
  const host = new AdapterHost();
  const credentials = new CredentialStore(() => path.join(app.getPath('userData'), 'secure-credentials.v1.json'), safeStorage);
  const apiConnections = new ApiConnectionStore(() => path.join(app.getPath('userData'), 'api-connections.v1.json'));
  const bridgeCursors = new BridgeCursorStore(() => path.join(app.getPath('userData'), 'bridge-cursors.v1.json'));
  const workspaceGrants = new WorkspaceGrantStore(() => path.join(app.getPath('userData'), 'workspace-grants.v1.json'));
  const profileDataRoot = path.join(app.getPath('userData'), 'AsteriumData');
  const protectedRoots = [profileDataRoot];
  const partnerWorkspaces: PartnerWorkspaceStore = new PartnerWorkspaceStore(() => path.join(app.getPath('userData'), 'conversation-workspaces.v1.json'), workspaceGrants, protectedRoots,
    (partnerId, previousGrantId) => conversationWorkspaces.pinDefaults(partnerId, previousGrantId));
  const partnerProfiles = new PartnerProfileStore(profileDataRoot);
  const studioRuntimeCatalog = new StudioRuntimeCatalog();
  const projectWorkspaces = new ProjectWorkspaceStore(
    path.join(app.getPath('userData'), 'project-workspaces.v1.json'),
    async () => {
      const custom = (await generalSettings.get()).settings.defaultProjectRoot;
      return custom ? validateProjectDirectory(custom) : options.environment?.projectsDirectory ?? path.join(app.getPath('documents'), 'Asterium Projects');
    },
  );
  const projectExecutionPolicies = new ProjectExecutionPolicyStore(() => path.join(app.getPath('userData'), 'project-execution-policies.v1.json'));
  const projectDomain = new ProjectDomainStore(() => path.join(app.getPath('userData'), 'project-domain.v1.json'));
  const projectNotebooks = new PartnerProjectNotebookService(partnerProfiles, projectDomain);
  const projectTaskExecutions = new ProjectTaskExecutionStore(() => path.join(app.getPath('userData'), 'project-task-executions.v1.json'));
  const projectWorkRoles = new ProjectWorkRoleStore(() => path.join(app.getPath('userData'), 'project-work-roles.v1.json'));
  const projectWorkflows = new ProjectWorkflowStore(() => path.join(app.getPath('userData'), 'project-workflows.v1.json'));
  const projectWorkflowTemplates = new ProjectWorkflowTemplateStore(() => path.join(app.getPath('userData'), 'project-workflow-templates.v1.json'));
  const projectWorkflowGenerations = new ProjectWorkflowGenerationStore(() => path.join(app.getPath('userData'), 'project-workflow-generations.v1.json'));
  const writerLeases = new WriterLeaseCoordinator();
  const nativeBindings = new NativeThreadBindingStore(() => path.join(app.getPath('userData'), 'native-thread-bindings.v1.json'));
  const sessionBootstrapRecorder = new SessionBootstrapRecorder(nativeBindings);
  const studioRooms = new StudioRoomStore(() => path.join(app.getPath('userData'), 'studio-rooms.v1.json'));
  const studioNotes = new StudioNoteStore(() => path.join(app.getPath('userData'), 'studio-notes.v1.json'));
  const projectLocationSelections = new Map<string, string>();
  const workflowGenerationRuntimeRef: { current?: ProjectWorkflowGenerationRuntime } = {};
  const artifacts = new ArtifactRegistry({
    storePath: path.join(app.getPath('userData'), 'artifacts.v1.json'),
    cacheDirectory: path.join(app.getPath('userData'), 'artifact-cache-v2'),
  });
  const projectFiles = new ProjectFileStore(() => path.join(app.getPath('userData'), 'project-files.v1.json'), projectWorkspaces);
  const projectBrowser = new ProjectBrowserService(projectWorkspaces, projectFiles);
  const projectChanges = new ProjectRunChangeRecorder(
    () => path.join(app.getPath('userData'), 'project-run-changes'), projectBrowser,
    async (roomId) => (await studioRooms.getRoom(roomId))?.metadata.projectId,
    (command) => projectTaskRuntimeRef.current?.changeContext(command),
    (projectId) => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectRunChangesChanged, projectId); },
  );
  const projectTaskOrchestrator = new ProjectTaskOrchestrator(
    projectTaskExecutions,
    projectDomain,
    projectExecutionPolicies,
    writerLeases,
    undefined,
    {
      workspaces: projectWorkspaces,
      handoffs: new ProjectTaskHandoffValidator({ validateFileRefs: (projectId, refs) => projectFiles.validateRefs(projectId, refs) }),
      reviews: new ProjectTaskReviewValidator(),
    },
  );
  const projectCoordinator = new ProjectMutationCoordinator();
  const studioMcpAccess = new StudioMcpAccessStore(() => path.join(app.getPath('userData'), 'studio-mcp-access.v1.json'), options.environment?.mcpPort, options.environment?.profile === 'autotest');
  const studioMcpService = new StudioMcpService(studioMcpAccess, studioRooms, projectCoordinator,
    (partnerId) => studioRuntimeCatalog.partner(partnerId)?.sourceMode === 'existing_thread');
  const groupQueries = new GroupQueryService(studioRooms, projectCoordinator, id => {
    const partner = studioRuntimeCatalog.partner(id);
    return partner ? { displayName: partner.publicIdentity.displayName, sourceMode: partner.sourceMode } : undefined;
  });
  const groupBridge = new GroupBridgeService(
    new GroupBridgeAccessStore(() => path.join(app.getPath('userData'), 'group-bridge-access.v1.json'), options.environment?.profile === 'dev' ? 17372 : 17371, options.environment?.profile === 'autotest'),
    new GroupBridgeJobStore(() => path.join(app.getPath('userData'), 'group-bridge-jobs.v1.sqlite')), groupQueries, studioRooms, projectCoordinator,
    id => { const partner = studioRuntimeCatalog.partner(id); return partner ? { sourceMode: partner.sourceMode, displayName: partner.publicIdentity.displayName } : undefined; },
    () => studioRuntimeCatalog.isInitialized(),
  );
  const groupBridgeHost = new GroupBridgeHost(groupBridge);
  studioMcpService.queries = groupQueries;
  studioMcpService.bridgeOwns = groupBridge.owns;
  const studioWakeJournal = new StudioWakeEventStore(() => path.join(app.getPath('userData'), 'studio-wake-events.v1.json'));
  const studioWakeEvents = new StudioWakeEvents(studioWakeJournal, studioRooms, studioRuntimeCatalog, projectCoordinator, studioMcpService);
  const studioMcpHost = new StudioMcpHost(studioMcpAccess, studioMcpService, studioWakeEvents);
  const publishProjectFiles = (snapshot: import('../shared/projectWorkspace').ProjectFilesSnapshot) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectFilesChanged, snapshot);
  };
  const projectFileDeletions = new ProjectFileDeletionService({
    files: projectFiles,
    artifacts,
    workspaces: projectWorkspaces,
    domain: projectDomain,
    executions: projectTaskExecutions,
    workflows: projectWorkflows,
    coordinator: projectCoordinator,
    trashItem: (absolutePath) => shell.trashItem(absolutePath),
  });
  const artifactDelivery = new ArtifactDeliveryService({
    artifacts,
    workspaces: projectWorkspaces,
    files: projectFiles,
    partnerName: async (partnerId) => (await partnerProfiles.runtimeProfile(partnerId))?.publicIdentity.displayName,
    coordinator: projectCoordinator,
  });
  const projectService = new ProjectService({
    workspaces: projectWorkspaces,
    partnerWorkspaces,
    rooms: studioRooms,
    notes: studioNotes,
    bindings: nativeBindings,
    transactions: new ProjectTransactionStore(() => path.join(app.getPath('userData'), 'project-transactions.v1.json')),
    deletions: new ProjectDeletionStore(() => path.join(app.getPath('userData'), 'project-deletions.v1.json')),
    executionPolicies: projectExecutionPolicies,
    domain: projectDomain,
    roles: projectWorkRoles,
    workflows: projectWorkflows,
    workflowTemplates: projectWorkflowTemplates,
    executions: projectTaskExecutions,
    artifacts,
    files: projectFiles,
    notebooks: projectNotebooks,
    coordinator: projectCoordinator,
    workflowActivationGuard: (operation) => projectTaskOrchestrator.withDispatchPaused(operation),
  });
  const projectLifecycle = new ProjectLifecycleService({ selections: projectLocationSelections, projectService, projectWorkspaces, generalSettings, artifactDelivery, projectWorkflowGenerations, projectChanges });
  const projectFileDelivery = new ProjectFileDeliveryCoordinator({
    delivery: artifactDelivery,
    artifacts,
    rooms: studioRooms,
    publish: publishProjectFiles,
  });
  void projectService.recover()
    .then(() => projectTaskOrchestrator.recover())
    .catch((error) => console.error('Failed to recover project state.', error));
  const apiSessions = new ApiAgentSessionStore(() => path.join(app.getPath('userData'), 'api-agent-sessions', 'v1'));
  const messageAttachments = new ConversationAttachmentStore({
    rootDirectory: () => path.join(app.getPath('userData'), 'conversation-attachments', 'v2'),
    legacyIndexPath: () => path.join(app.getPath('userData'), 'message-attachments.v1.json'),
  });
  const singleChatHistory = new SingleChatHistoryStore(() => app.getPath('userData'));
  const singleChatMessages = new SingleChatMessageStore(() => path.join(app.getPath('userData'), 'single-chat-messages.v1.json'), singleChatHistory);
  const conversationWorkspaces: ConversationWorkspaceService = new ConversationWorkspaceService({
    history: singleChatHistory, partners: partnerWorkspaces, grants: workspaceGrants, leases: writerLeases,
    protectedRoots: [...protectedRoots, app.getPath('userData')],
    canSwitch: (id, hasSession) => {
      const p = studioRuntimeCatalog.partner(id);
      void hasSession;
      return Boolean(p?.available && (p.sourceMode === 'api_partner' || p.runtime.kind === 'local'));
    },
    releaseRuntime: (partnerId, conversationId) => host.releaseConversation(partnerId, conversationId),
    isDeleted: id => conversationDeletions.isDeleted(id),
    importedDirectory: async (partnerId, conversationId) => {
      const binding = await nativeBindings.getForScope(partnerId, 'single', conversationId);
      return binding?.state === 'active' ? binding.importedCodexWorkspace?.directory : undefined;
    },
  });
  const studioAttachments = new StudioAttachments(messageAttachments, {
    workspaces: projectWorkspaces,
    rooms: studioRooms,
    onArchived: (projectId) => projectFileDelivery.publish(projectId),
  });
  const partnerMemories = new PartnerMemoryService(partnerProfiles, { ready: prepareMemoryStorage });
  const partnerMemoryBriefings = new PartnerMemoryBriefingService(partnerMemories);
  const sessionBootstraps = new SessionBootstrapService(partnerProfiles, partnerMemoryBriefings, nativeBindings, studioRooms, apiSessions);
  const memorySources = new MemorySourceService(singleChatMessages, studioRooms);
  const partnerMemoryTools = new PartnerMemoryToolService(partnerMemories, memorySources);
  const partnerMemoryManagement = new PartnerMemoryManagementService(partnerMemories, partnerMemoryTools, partnerMemoryBriefings);
  const fallbackEligible = (partnerId: string) => {
    const partner = studioRuntimeCatalog.partner(partnerId);
    return Boolean(partner?.available && partner.sourceMode !== 'existing_thread' && partner.management.memoryMode === 'asterium');
  };
  const apiExtensions = new ApiExtensionStore(() => path.join(app.getPath('userData'), 'api-extensions.v1.json'), credentials.forNamespace(API_EXTENSION_CREDENTIAL_PREFIX), (partnerId) => {
    const partner = studioRuntimeCatalog.partner(partnerId);
    return Boolean(partner?.available && partner.sourceMode === 'api_partner' && partner.runtime.kind === 'api');
  });
  const memoryFallbackSettings = new MemoryFallbackSettingsStore(() => path.join(app.getPath('userData'), 'memory-fallback-settings.v1.json'), credentials, fallbackEligible);
  const sandboxProcesses = new WindowsSandboxProcess(app.isPackaged ? path.join(process.resourcesPath, 'sandbox') : path.join(app.getAppPath(), '.sandbox-build', 'sandbox'),
    path.join(app.getPath('userData'), 'sandbox-state'), [...protectedRoots, app.getPath('userData')]);
  const extensionLaunchBackend = new ExecutionBackendRouter(async () => (await generalSettings.get()).settings, new SandboxExtensionLaunchBackend(sandboxProcesses));
  const mcpManagementWorkspace = new McpManagementWorkspace(workspaceGrants, [...protectedRoots, app.getPath('userData')]);
  const mcpConnections = new McpConnectionManager(apiExtensions, extensionLaunchBackend, 15_000, configuration => mcpManagementWorkspace.resolve(configuration));
  generalSettings.setSandboxTransition((before, after) => extensionLaunchBackend.beginSettingsChange(before, after, networkOnly => mcpConnections.invalidateLocalExecution(networkOnly)));
  const memoryFallbackJobs = new MemoryFallbackJobStore(() => path.join(app.getPath('userData'), 'memory-fallback-jobs.v1.json'));
  const memorySqliteCutover = new SqliteMemoryCutover(profileDataRoot, app.getPath('userData'), memoryFallbackJobs, async () => [
    ...singleChatFallbackInputs(await singleChatMessages.list()),
    ...studioFallbackInputs(await studioRooms.listAll()),
  ]);
  async function prepareMemoryStorage() { return memorySqliteCutover.run(); }
  const memoryFallbackInventory = new MemoryFallbackInventory(singleChatMessages, studioRooms, memoryFallbackJobs, memoryFallbackSettings, fallbackEligible);
  const conversationDeletions = new ConversationDeletionService({
    deletions: new ConversationDeletionStore(() => path.join(app.getPath('userData'), 'conversation-deletions.v1.json')),
    apiSessions,
    attachments: messageAttachments,
    bindings: nativeBindings,
    messages: singleChatMessages,
  });
  void conversationDeletions.recover().catch((error) => console.error('Failed to recover conversation deletion cleanup.', error));
  const nativeSessionImports = new NativeSessionImportService({
    bindings: nativeBindings, catalog: studioRuntimeCatalog, profiles: partnerProfiles, workspaces: partnerWorkspaces,
    grants: workspaceGrants, conversations: conversationWorkspaces, history: singleChatHistory, deletions: conversationDeletions, leases: writerLeases,
  });
  const antigravityProxy = async () => {
    const proxyRule = await session.defaultSession.resolveProxy('https://oauth2.googleapis.com/').catch(() => 'DIRECT');
    const proxyHost = /^PROXY ([\w.-]+:\d+)(?:;|$)/.exec(proxyRule)?.[1];
    return proxyHost ? `http://${proxyHost}` : undefined;
  };
  const antigravityInstallation = new AntigravityInstallation(() => app.getPath('userData'), antigravityProxy);
  const localRuntimeResolver = createLocalRuntimeResolver({
    nativeBindings,
    singleChatHistory,
    conversationDeletions,
    workspaceGrants,
    grants,
    protectedRoots,
    userDataDirectory: () => app.getPath('userData'),
  });
  const { availableImportedDirectory, resolveSelectedCodexRuntime, resolveCodexDirectoryRuntime, resolveImportedCodexRuntime, importedCodexBinding, ensureCodexInstallation, resolveCodexLifecycleRuntime, resolveWorkspaceGrant, ensureClaudeInstallation, refreshCodexInstallation, refreshClaudeInstallation, currentCodexInstallation } = localRuntimeResolver;
  const apiProviders = createDefaultApiProviderRegistry();
  const delegationHandles: { delivery?: DelegationResultDelivery; conversation?: DelegationConversationRuntime } = {};
  const delegation = new PartnerDelegation(
    () => path.join(app.getPath('userData'), 'partner-delegation.v1.json'),
    (batch, task, signal, lookupOnly) => {
      if (task.review) return executeExistingReview(batch, task, task.review, signal, lookupOnly);
      if (task.existingChat) return executeExistingAttachment(batch, task, task.existingChat, signal);
      return executeDelegation(batch, task, signal);
    },
    () => delegationHandles.delivery?.kick(),
  );
  const codexRegeneration = new CodexRegenerationService({ bindings: nativeBindings, history: singleChatHistory, deletions: conversationDeletions,
    hidden: command => delegation.hiddenHistoryInputs(command.conversationId, command.partnerId, command.sessionId!),
  });
  const claudeRegeneration = new ClaudeRegenerationService({ bindings: nativeBindings, history: singleChatHistory,
    isDeleted: id => conversationDeletions.isDeleted(id), isClaude: async id => await partnerProfiles.localAdapter(id) === 'claude_code' });
  const unsubscribeDelegationLease = writerLeases.subscribeAvailable(scope => {
    if (scope.kind === 'conversation') delegationHandles.delivery?.kick();
  });
  function withDelegationChatPriority<T>(conversationId: string, start: () => Promise<T>) {
    return delegationHandles.delivery ? delegationHandles.delivery.withUserPriority(conversationId, start) : start();
  }
  const chatGptOAuth = new ChatGptOAuthService(new ChatGptOAuthStore(() => path.join(app.getPath('userData'), 'chatgpt-oauth.v1.json'), credentials.forNamespace(OAUTH_CREDENTIAL_PREFIX)), url => shell.openExternal(url), (input, init) => net.fetch(input instanceof URL ? input.href : input, init));
  const configuredApiOptions = createApiRuntimeConfiguration(credentials, chatGptOAuth);
  const apiCredentialAccess = {
    save: credentials.save.bind(credentials), delete: credentials.delete.bind(credentials),
    has: async (ref: string) => isChatGptOAuthReference(ref) ? (await chatGptOAuth.status()).accounts.some(a => a.id === ref && a.connected) : credentials.has(ref),
  };
  const contextHandoff = new ContextHandoffService(singleChatMessages, studioRooms, id => {
    const partner = studioRuntimeCatalog.partner(id);
    return Boolean(partner?.available && (partner.runtime.kind === 'local' || partner.runtime.kind === 'api'));
  }, id => studioRuntimeCatalog.partner(id)?.publicIdentity.displayName ?? '伙伴');
  const { connectImport, connectFallback } = createMemoryModelConnections({ memoryFallbackSettings });
  const memoryImport = new MemoryImportService(partnerMemories, fallbackEligible, connectImport);
  const memoryFallbackScheduler = new MemoryFallbackScheduler(memoryFallbackSettings, memoryFallbackJobs, memoryFallbackInventory,
    new MemoryConsolidation(partnerMemories, memorySources), connectFallback, fallbackEligible);
  const unsubscribeFallbackInventory = memoryFallbackInventory.subscribe(() => { void memoryFallbackScheduler.revalidate().catch(() => memoryFallbackScheduler.cancelCurrent()); });
  const runtimeFactory = new PartnerRuntimeFactory({
    host,
    credentials,
    bridgeCursors,
    apiSessions,
    attachments: messageAttachments,
    braveApiKey: () => credentials.get(BRAVE_SEARCH_CREDENTIAL_REF),
    protectedRoots,
    apiProviders,
    apiExtensions,
    mcpConnections,
    extensionLaunchBackend,
  });
  const existingThreadWatches = new ExistingThreadWatchRegistry<ExistingThreadConnectionStatus>();
  const { sessionCompactions, profileReloads } = createSessionMaintenanceRuntime({
    conversationWorkspaces,
    apiConnections,
    apiProviders,
    apiSessions,
    configuredApiOptions,
    conversationDeletions,
    host,
    nativeBindings,
    partnerProfiles,
    partnerWorkspaces,
    runtimeFactory,
    singleChatMessages,
    studioRuntimeCatalog,
    writerLeases,
    availableImportedDirectory,
    ensureClaudeInstallation,
    importedCodexBinding,
    resolveCodexLifecycleRuntime,
    resolveImportedCodexRuntime,
    resolveWorkspaceGrant,
  });
  const prepareStudioTurn = createStudioTurnRuntime({
    nativeBindings,
    resolveCodexLifecycleRuntime,
    studioAttachments,
    studioRooms,
  });
  const sessionCommands = new SessionCommandService({ bindings: nativeBindings, catalog: studioRuntimeCatalog, messages: singleChatMessages, leases: writerLeases, compactions: sessionCompactions, reload: (request) => profileReloads.execute(request), isDeleted: (id) => conversationDeletions.isDeleted(id) });
  const diaryCatalog = new PartnerDiaryCatalog(studioRuntimeCatalog);
  const { executeDelegation, existingReviewConnection, reviewConnectionFingerprint, reviewClient, assertReviewThread, executeExistingReview, executeExistingAttachment } = createDelegationExecutor({
    apiConnections,
    apiProviders,
    configuredApiOptions,
    conversationDeletions,
    credentials,
    diaryCatalog,
    ensureClaudeInstallation,
    ensureCodexInstallation,
    extractDocument: options.extractDelegationDocument,
    messageAttachments,
    singleChatMessages,
    studioRuntimeCatalog,
    temporaryDirectory: () => app.getPath('temp'),
  });
  const studioWakeControl = new StudioWakeControlService(() => path.join(app.getPath('userData'), 'studio-wake-settings.v1.json'), {
    autoConnect: restoreBackgroundServices,
    connection: (partnerId) => {
      const current = diaryCatalog.current(partnerId);
      return studioRuntimeCatalog.partner(partnerId)?.sourceMode === 'existing_thread' && current?.identity.available ? current.existing : undefined;
    },
    ready: async (partnerId) => {
      const status = await studioMcpHost.status();
      return status.running && Boolean(status.configuration.publicOrigin) && status.credentials.some((item) => item.partnerId === partnerId && !item.revokedAt);
    },
    secret: (ref) => credentials.get(ref),
  });
  const wakeReadinessChanged = () => { void studioWakeControl.changed().catch(() => undefined); };
  const groupBridgeStartup = app.whenReady().then(async () => {
    await groupBridge.ready;
    if (restoreBackgroundServices) try { await groupBridgeHost.restore(); } catch { /* Status retains failure for explicit retry. */ }
  });
  const studioMcpStartup = app.whenReady().then(async () => {
    await groupBridge.ready;
    if (restoreBackgroundServices) try { await studioMcpHost.restore(); } catch { /* Host status retains the error; manual start remains available. */ }
    wakeReadinessChanged();
  });
  const diaries = new PartnerDiaryService(partnerProfiles);
  const diarySettings = new PartnerDiarySettingsStore(() => path.join(app.getPath('userData'), 'partner-diary-settings.v1.json'),
    (id) => singleChatMessages.getConversation(id), (id) => diaryCatalog.identity(id));
  const diaryScheduler = new PartnerDiaryScheduler({
    settings: diarySettings, store: (id) => diaries.store(id), source: (id) => singleChatMessages.getConversation(id),
    identity: (id) => diaryCatalog.identity(id), leases: writerLeases,
    generate: createDiaryGeneration({
    apiConnections,
    apiProviders,
    configuredApiOptions,
    credentials,
    diaryCatalog,
    partnerProfiles,
    ensureClaudeInstallation,
    ensureCodexInstallation,
    userDataDirectory: () => app.getPath('userData'),
  }),
  });

  const automationStore = new AutomationStore(() => path.join(app.getPath('userData'), 'automations.v1.json'));
  const automationConfirmations = new AutomationConfirmations(() => { notifications?.confirmations(automationConfirmations.list()); const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.automationsConfirmationsChanged); });
  const automationHandles: { runtime?: AutomationRuntime; scheduler?: AutomationScheduler } = {};
  const { automationWorkspaceSignature, checkAutomation, attachAutomationCommand, targets } = createAutomationTargetPolicy({
    conversationWorkspaces,
    automationHandles,
    conversationDeletions,
    nativeBindings,
    partnerWorkspaces,
    projectWorkspaces,
    singleChatMessages,
    studioRooms,
    studioRuntimeCatalog,
    useLegacyRunPath,
    writerLeases,
  });
  const automationService = new AutomationService(automationStore, {
    runtimeReady: () => restoreBackgroundServices && Boolean(automationHandles.scheduler),
    get scheduler() { return restoreBackgroundServices ? automationHandles.scheduler : undefined; },
    targets: targets,
  });
  const mailParser = new MailParserWorker(path.join(__dirname, 'mailParseWorker.js'));
  const mail = new MailService(
    new MailAccountStore(() => path.join(app.getPath('userData'), 'mail-accounts.v1.json'), credentials.forNamespace(MAIL_CREDENTIAL_PREFIX)),
    new MailJobStore(() => path.join(app.getPath('userData'), 'mail-jobs.v1.sqlite')),
    new MailImapClient(mailParser), automationStore, {
      targets,
      supportsPartner: id => { const p = studioRuntimeCatalog.partner(id); return Boolean(p && p.sourceMode !== 'existing_thread' && (p.runtime.kind === 'api' || (p.runtime.kind === 'local' && ['codex_cli', 'claude_code'].includes(p.runtime.adapterType)))); },
      validConversation: async owner => { const c = await singleChatMessages.getConversation(owner.conversationId); return Boolean(c && c.partnerId === owner.partnerId && !c.isArchived && !c.isDisabled && !await conversationDeletions.isDeleted(owner.conversationId) && (!owner.sessionId || c.sessionId === owner.sessionId)); },
      backgroundEnabled: () => restoreBackgroundServices && !useLegacyRunPath,
      scheduler: () => restoreBackgroundServices ? automationHandles.scheduler : undefined,
      restoreResult: async (run, summary) => {
        const t = run.definition.target, owner = `mail-recovery:${run.id}`;
        const lease = writerLeases.tryAcquire({ kind: 'conversation', partnerId: t.partnerId, conversationId: t.conversationId }, owner);
        if (!lease) throw new Error('MAIL_TARGET_UNAVAILABLE');
        try { if (!(await checkAutomation(run, owner)).available) throw new Error('MAIL_TARGET_UNAVAILABLE');
        await singleChatMessages.upsertMessage(t.conversationId, t.partnerId, {
          messageId: 'automation-result:' + run.id, automationRunId: run.id, authorType: 'partner', authorId: run.definition.target.partnerId, content: summary,
          createdAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }), occurredAt: run.startedAt ?? new Date().toISOString(), completedAt: new Date().toISOString(), fallbackEligible: true,
        }, t.nativeThreadId); } finally { lease.release(); }
      },
    },
  );
  const checkAutomationWithMail = async (run: import('../shared/automations').AutomationRun, owner?: string) => {
    const check = await checkAutomation(run, owner); if (!check.available || !run.definition.managedMail) return check;
    try { await mail.briefings.validate(run, run.mailBatchId ? await mail.jobs.get(run.mailBatchId) : undefined); return check; }
    catch { return { available: false, reason: '邮箱授权或简报设置已变化，请重新绑定。' }; }
  };
  const unsubscribeMail = mail.subscribe(() => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.mailChanged); });
  const unsubscribeAutomations = automationStore.subscribe(() => { if (notifications) void automationStore.snapshot().then(snapshot => notifications.automations(snapshot.runs)).catch(() => undefined); const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.automationsChanged); });
  const requireSender = (event: IpcMainInvokeEvent) => {
    const window = getWindow();
    if (!window || event.sender !== window.webContents) throw new Error('INVALID_IPC_SENDER');
    return window;
  };
  registerDelegationIpc(ipcMain, delegation, requireSender);
  registerDesktopNavigationIpc(ipcMain, notifications, options, requireSender);
  registerStorageIpc(ipcMain, generalSettings, options, protectedRoots, requireSender);
  registerAppUpdateIpc(ipcMain, options, requireSender);
  const unsubscribeUpdates = options.updates?.subscribe(snapshot => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.updatesChanged, snapshot); });
  registerGeneralSettingsIpc(ipcMain, generalSettings, requireSender, options.previewNotification);
  const unsubscribeGeneralSettings = generalSettings.subscribe(snapshot => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.generalSettingsChanged, snapshot); });
  const qqHandles: { runtime?: QQRuntimeBridge; service?: QQService } = {};
  const projectTaskRuntimeRef: { current?: ProjectTaskRuntime } = {};
  const { sendEvent, transformRuntimeEvent, delivery, notifyHandoffDelivered } = createRuntimeEventBridge({
    channelOwns: id => qqHandles.runtime?.owns(id) ?? false,
    channelEvent: event => qqHandles.runtime?.incoming(event),
    automationConfirmations,
    automationHandles,
    getWindow,
    notifications,
    partnerProfiles,
    projectFileDelivery,
    projectTaskRuntimeRef,
    sessionCommands,
    singleChatHistory,
    studioRuntimeCatalog,
  });
  const studioOrchestration = { orchestrator: undefined as StudioOrchestrator | undefined };
  const unsubscribeStudioRooms = studioRooms.subscribe((snapshot) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.studioRoomChanged, snapshot);
    notifications?.room(snapshot);
    void groupBridge.ready.then(() => groupBridge.observe(snapshot)).catch(() => console.error('Group bridge status could not be reconciled.'));
    studioOrchestration.orchestrator?.handleSnapshot(snapshot);
    if (!snapshot.streaming) void memoryFallbackInventory.refresh().catch(() => console.error('Memory fallback inventory could not be updated.'));
  });
  const unsubscribePartnerMemories = partnerMemories.subscribe((change) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.memoryArchiveChanged, change);
  });
  const hydrateManagedRuntimeProfile = async (command: SendMessageCommand) => {
    return sessionBootstraps.prepare(command);
  };
  const unsubscribePartnerWorkspaces = partnerWorkspaces.subscribe(async (state: PartnerWorkspaceState) => {
    await extensionLaunchBackend.invalidatePartner(state.partnerId, () => mcpConnections.invalidateLocalPartner(state.partnerId));
    studioRuntimeCatalog.updateWorkspace(state);
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.partnerWorkspaceChanged, state);
  });
  const unsubscribePartnerProfiles = partnerProfiles.subscribe((profiles) => {
    studioRuntimeCatalog.applyProfiles(profiles);
    void diaryScheduler.changed().catch(() => console.error('Diary schedule update failed.'));
    void memoryFallbackInventory.refresh().catch(() => console.error('Memory fallback inventory could not be updated.'));
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.partnerProfilesChanged, profiles);
  });
  const unsubscribeProjectExecutionPolicies = projectExecutionPolicies.subscribe((policy) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectExecutionPolicyChanged, policy);
  });
  const reconcileProjectState = createProjectStateReconciler(projectTaskOrchestrator, projectWorkflows);
  const unsubscribeProjectDomain = projectDomain.subscribe((snapshot) => {
    notifications?.tasks(snapshot.tasks);
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectDomainChanged, { type: 'snapshot', snapshot });
    reconcileProjectState(snapshot);
  });
  const unsubscribeProjectTaskExecutions = projectTaskExecutions.subscribe((snapshot) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectTaskExecutionChanged, { type: 'snapshot', snapshot });
  });
  const unsubscribeProjectWorkRoles = projectWorkRoles.subscribe((change) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectRolesChanged, change);
  });
  const unsubscribeProjectWorkflows = projectWorkflows.subscribe((change) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectWorkflowsChanged, change);
  });
  const unsubscribeProjectWorkflowTemplates = projectWorkflowTemplates.subscribe((change) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectWorkflowsChanged, change);
  });
  const unsubscribeProjectWorkflowGenerations = projectWorkflowGenerations.subscribe((change) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.projectWorkflowGenerationChanged, change);
  });

  const saveArtifactToProject = async (artifactId: string, projectId: string, source: 'partner' | 'user' = 'partner') => {
    return projectFileDelivery.deliver({ artifactId, projectId, source });
  };

  registerProjectLifecycleIpc(ipcMain, projectLifecycle, projectService, requireSender);
  registerProjectTaskIpc(ipcMain, projectService, requireSender);
  registerProjectRoleIpc(ipcMain, projectService, requireSender);
  registerProjectWorkflowQueryIpc(ipcMain, projectService, requireSender);
  registerProjectWorkflowMutationIpc(ipcMain, { projectService, projectTaskOrchestrator, getPartnerRuntimePort: () => partnerRuntimePort }, requireSender);
  registerProjectWorkflowTemplateIpc(ipcMain, projectService, requireSender);
  registerProjectWorkflowGenerationIpc(ipcMain, { projectWorkflowGenerations, workflowGenerationRuntimeRef }, requireSender);
  registerProjectTaskExecutionIpc(ipcMain, { projectTaskOrchestrator, getPartnerRuntimePort: () => partnerRuntimePort }, requireSender);
  registerProjectWorkspaceCreationIpc(ipcMain, projectLifecycle, requireSender);
  registerProjectWorkspaceIpc(ipcMain, projectService, projectWorkspaces, requireSender);
  registerProjectFileOpenIpc(ipcMain, projectFiles, requireSender);

  registerProjectRunChangesIpc(ipcMain, projectChanges, requireSender);
  registerProjectFileQueryIpc(ipcMain, projectBrowser, artifactDelivery, requireSender);
  registerProjectFileDeletionIpc(ipcMain, { projectFileDeletions, publishProjectFiles }, requireSender);

  registerProjectManagementIpc(ipcMain, projectLifecycle, projectService, requireSender);

  registerStudioRoomSyncIpc(ipcMain, projectService, isStudioRoomMetadata, requireSender);

  registerStudioNoteIpc(ipcMain, studioNotes, requireSender);

  registerProjectNotebookIpc(ipcMain, projectNotebooks, archivedMarkdownFileName, requireSender);

  registerStudioRoomIpc(ipcMain, studioRooms, archivedMarkdownFileName, requireSender);

  registerStudioRoomMaintenanceIpc(ipcMain, { projectCoordinator, studioRooms, studioAttachments, projectService, memoryFallbackInventory }, requireSender);

  registerStudioRoundCancellationIpc(ipcMain, { studioOrchestration, studioRooms }, requireSender);

  registerStudioWakeIpc(ipcMain, studioWakeControl, requireSender);

  registerStudioMcpHostIpc(ipcMain, { studioMcpHost, studioMcpStartup, wakeReadinessChanged }, requireSender);
  registerStudioMcpCredentialIpc(ipcMain, { projectCoordinator, studioRuntimeCatalog, studioMcpAccess, studioMcpHost, wakeReadinessChanged,
    bindSingleChat: partnerId => externalPartnerTools.bind(partnerId) }, requireSender);
  registerGroupBridgeIpc(ipcMain, groupBridgeHost, groupBridgeStartup, requireSender);
  registerMailIpc(ipcMain, mail, requireSender);

  registerStudioRoundIpc(ipcMain, { studioOrchestration, contextHandoff, prepareStudioTurn, studioRooms, isStudioRoomMetadata }, requireSender);

  registerNativeSingleBindingIpc(ipcMain, { conversationDeletions, singleChatHistory, nativeBindings }, requireSender);

  registerArtifactIpc(ipcMain, {
    requireSender, artifacts, saveArtifactToProject, projectFileDeletions, publishProjectFiles,
  });
  registerAttachmentSelectionIpc(ipcMain, messageAttachments, requireSender);
  registerAttachmentAccessIpc(ipcMain, { messageAttachments, artifacts, saveArtifactToProject }, requireSender);
  const cancelDelegation = async (id: string) => await delegationHandles.delivery?.cancelConversation(id) ?? false;
  registerAttachmentMaintenanceIpc(ipcMain, { messageAttachments, cancelDelegation, delegation }, requireSender);
  const conversationLifecycle = new ConversationLifecycleService({ cancelDelegation, writerLeases, conversationDeletions, delegation, diarySettings, diaryScheduler, memoryFallbackInventory });
  registerConversationHistoryIpc(ipcMain, { recoverCodexRegeneration: async () => (await Promise.all([codexRegeneration.recover(), claudeRegeneration.recover()])).some(Boolean), conversationWorkspaces, onChannelConversationUnavailable: async id => { await qqHandles.service?.onConversationUnavailable(id); }, conversationLifecycle, conversationDeletions, singleChatHistory, singleChatMessages, nativeBindings, diarySettings, diaryScheduler, memoryFallbackInventory, mail }, requireSender);

  const delegationToolFor = createDelegationToolHandler({
    apiConnections,
    artifacts,
    assertReviewThread,
    conversationDeletions,
    delegation,
    delegationHandles,
    existingReviewConnection,
    messageAttachments,
    reviewClient,
    reviewConnectionFingerprint,
    studioRuntimeCatalog,
  });
  const externalPartnerTools = new ExternalPartnerTools({
    withAuthority: operation => projectCoordinator.run(operation),
    history: singleChatHistory,
    messages: singleChatMessages,
    artifacts,
    catalog: studioRuntimeCatalog,
    currentThread: partnerId => diaryCatalog.current(partnerId)?.existing?.threadId,
    delegation,
    toolsFor: delegationToolFor,
    emit: sendEvent,
  });
  studioMcpHost.partnerTools = externalPartnerTools;
  const externalPartnerPairing = new ExternalPartnerPairingService(() => path.join(app.getPath('userData'), 'external-partner-pairings.v1.json'), {
    withAuthority: operation => projectCoordinator.run(operation),
    access: studioMcpAccess, host: studioMcpHost, credentials,
    connection: id => diaryCatalog.current(id)?.existing,
    bind: id => externalPartnerTools.bind(id),
  });
  registerPartnerToolsIpc(ipcMain, externalPartnerPairing, requireSender);
  const runtimeToolsFor = createRuntimeToolBindings({
    conversationWorkspaces,
    mail,
    groupQueries, bridgeOwns: groupBridge.owns,
    automationAgentTools: () => automationAgentTools,
    automationHandles,
    artifacts,
    delegationHandles,
    delegationToolFor,
    messageAttachments,
    partnerMemoryTools,
    partnerWorkspaces,
    projectNotebooks,
    projectTaskRuntimeRef,
    studioRooms,
    studioRuntimeCatalog,
    workflowGenerationRuntimeRef,
  });
  const { hooks, persistFirstSingleChatBinding, captureGuidanceSource, markAcceptedStudioSpeakingMode } = createRuntimeRunHooks({
    claudeRegeneration,
    codexRegeneration,
    channel: { validate: async c => { await qqHandles.runtime?.validate(c); }, observe: async (e, c) => { await qqHandles.runtime?.observe(e, c); }, fail: c => qqHandles.runtime?.fail(c), released: async c => { await qqHandles.runtime?.released(c); } },
    automationHandles,
    checkAutomation: (run, owner) => checkAutomationWithMail(run, owner),
    delegation,
    delegationHandles,
    delivery,
    hydrateManagedRuntimeProfile,
    nativeBindings,
    notifyHandoffDelivered,
    projectChanges,
    projectTaskRuntimeRef,
    sendEvent,
    sessionBootstrapRecorder,
    singleChatHistory,
    singleChatMessages,
    studioOrchestration,
    studioRooms,
    transformRuntimeEvent,
    workflowGenerationRuntimeRef,
  });
  const runCoordinator = new RunCoordinator(host, hooks, writerLeases);
  const { startAdapterRun } = createLegacyRunPath({
    captureGuidanceSource,
    delivery,
    host,
    hydrateManagedRuntimeProfile,
    markAcceptedStudioSpeakingMode,
    nativeBindings,
    notifyHandoffDelivered,
    persistFirstSingleChatBinding,
    sendEvent,
    sessionBootstrapRecorder,
    studioOrchestration,
    studioRooms,
    transformRuntimeEvent,
    writerLeases,
  });
  const antigravitySessions = new AntigravitySessionService();
  const { startApiRuntime, startLocalRuntime } = createMessageRuntime({
    claudeRegeneration,
    codexRegeneration,
    assertImportedNative: (partnerId, conversationId, sessionId, adapterType, scope, projectOverride) => nativeSessionImports.assertCommand(partnerId, conversationId, sessionId, adapterType, scope, projectOverride),
    conversationWorkspaces,
    apiConnections,
    apiProviders,
    attachAutomationCommand: command => attachAutomationCommand(command),
    availableImportedDirectory,
    configuredApiOptions,
    antigravityRuntime: async command => {
      const binding = await nativeBindings.getForScope(command.partnerId, 'single', command.conversationId);
      if (!binding && command.sessionId) {
        if (await nativeBindings.isBoundNativeThread(command.sessionId, { scope: 'single', scopeId: command.conversationId })) throw new Error('ANTIGRAVITY_SESSION_ALREADY_BOUND');
        const selection = await conversationWorkspaces.binding(command.partnerId, command.conversationId);
        const cwd = selection.cwdGrantId && await resolveWorkspaceGrant(selection.cwdGrantId);
        if (!cwd) throw new Error('PARTNER_ROOT_GRANT_REQUIRED');
        await antigravitySessions.assertSession(await antigravityInstallation.executable(), cwd, command.sessionId, await antigravityProxy());
      } else if ((binding?.nativeThreadId || undefined) !== command.sessionId) throw new Error('ANTIGRAVITY_SESSION_MISMATCH');
      return {
        executablePath: await antigravityInstallation.executable(),
        proxy: await antigravityProxy(),
      };
    },
    ensureClaudeInstallation,
    hydrateManagedRuntimeProfile,
    importedCodexBinding,
    messageAttachments,
    partnerWorkspaces,
    protectedRoots,
    resolveImportedCodexRuntime,
    resolveSelectedCodexRuntime,
    resolveWorkspaceGrant,
    runCoordinator,
    runtimeFactory,
    runtimeToolsFor,
    singleChatMessages,
    startAdapterRun,
    useLegacyRunPath,
  });
  const qq = createQQIntegration({ dataPath: () => app.getPath('userData'), credentials, targets,
    workspaceSignature: automationWorkspaceSignature, backgroundEnabled: () => restoreBackgroundServices && !useLegacyRunPath,
    messages: singleChatMessages, catalog: studioRuntimeCatalog, coordinator: runCoordinator, bindings: nativeBindings,
    leases: writerLeases, deletions: conversationDeletions,
    startApi: r => withDelegationChatPriority(r.command.conversationId, () => startApiRuntime(r)),
    startLocal: r => withDelegationChatPriority(r.command.conversationId, () => startLocalRuntime(r)),
    activity: value => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.qqActivity, value); },
  });
  qqHandles.runtime = qq.runtime;
  qqHandles.service = qq.service;
  registerQQIpc(ipcMain, qq.service, requireSender);
  const unsubscribeQQ = qq.service.subscribe(() => { const window = getWindow(); if (window && !window.isDestroyed()) window.webContents.send(AGENT_IPC.qqChanged); });
  const taskOptions = createProjectTaskRuntimeOptions({
    studioRuntimeCatalog,
    nativeBindings,
    startApiRuntime,
    startLocalRuntime,
    runCoordinator,
    projectTaskOrchestrator,
    projectTaskRuntimeRef,
    projectChanges,
    projectFiles,
  });
  const workflowOptions = createWorkflowGenerationRuntimeOptions({
    projectWorkflowGenerations,
    studioRooms,
    studioRuntimeCatalog,
    nativeBindings,
    projectDomain,
    projectWorkRoles,
    projectService,
    projectWorkflows,
    startApiRuntime,
    startLocalRuntime,
    runCoordinator,
    temporaryDirectory: () => options.environment?.temporaryDirectory ?? app.getPath('temp'),
  });
  const projectTaskRuntime = new ProjectTaskRuntime(taskOptions);
  projectTaskRuntimeRef.current = projectTaskRuntime;
  const workflowGenerationRuntime = new ProjectWorkflowGenerationRuntime(workflowOptions);
  workflowGenerationRuntimeRef.current = workflowGenerationRuntime;
  void workflowGenerationRuntime.recover().catch((error) => console.error('Failed to recover workflow generations.', error));
  const partnerRuntimePort = new PartnerRuntimePort({
    prepareTurn: prepareStudioTurn,
    startApi: startApiRuntime,
    startLocal: startLocalRuntime,
    cancelRun: (command) => runCoordinator.cancel(command),
    startProjectTask: (command) => projectTaskRuntime.startProjectTask(command),
    projectTaskWriterScope: projectTaskRuntime.workspaceWriterScope,
  });
  const studioOrchestrator = new StudioOrchestrator(studioRooms, studioRuntimeCatalog, partnerRuntimePort, projectCoordinator, projectExecutionPolicies, studioAttachments, groupBridge);
  studioOrchestration.orchestrator = studioOrchestrator;
  const { sendExistingThreadChanged, onReply } = createExistingThreadEvents({
    getWindow,
    diaryCatalog,
    diaryScheduler,
    sendEvent,
  });
  const antigravityModels = new AntigravityModelService();
  registerAntigravityIpc(ipcMain, antigravityInstallation, requireSender, async ({ partnerId }) => {
    const partner = studioRuntimeCatalog.partner(partnerId);
    // Antigravity remains unavailable to studio tools. Query only its metadata,
    // using an existing local partner's authorized workspace, never a UI path.
    if (partner?.sourceMode !== 'local_cli') throw new Error('LOCAL_PARTNER_REQUIRED');
    const grants = await partnerWorkspaces.grantIds(partnerId);
    const rootId = grants?.cwdGrantId;
    const cwd = rootId && await resolveWorkspaceGrant(rootId);
    if (!cwd) throw new Error('PARTNER_ROOT_GRANT_REQUIRED');
    return antigravityModels.list(await antigravityInstallation.executable(), cwd, undefined, await antigravityProxy());
  }, async request => {
    const cwd = await resolveWorkspaceGrant(request.workspaceGrantId);
    if (!cwd) throw new Error('WORKSPACE_GRANT_REQUIRED');
    const list = await antigravitySessions.list(await antigravityInstallation.executable(), cwd, await antigravityProxy(), request.cursor);
    const opened = new Set(await nativeBindings.activeNativeThreadIds());
    return { ...list, sessions: list.sessions.map(session => ({ ...session, ...(opened.has(session.sessionId) ? { alreadyOpen: true } : {}) })) };
  });
  registerNativeConversationImportIpc(ipcMain, nativeSessionImports, async (sender, cursor) => {
    const executable = await antigravityInstallation.executable(), proxy = await antigravityProxy();
    const discovered = await antigravitySessions.discover(executable, os.homedir(), proxy, cursor);
    const opened = new Set(await nativeBindings.activeNativeThreadIds());
    const sessions = await Promise.all(discovered.sessions.map(async session => {
      if (!await availableImportedDirectory(session.cwd)) return undefined;
      // Grant the native spelling (including a junction alias), while the grant
      // service still checks its canonical target against protected directories.
      const cwd = session.cwd;
      const selectionId = nativeSessionImports.select(sender, { adapterType: 'antigravity_acp', sessionId: session.sessionId,
        title: session.title, cwd, verify: () => antigravitySessions.assertSession(executable, cwd, session.sessionId, proxy) });
      return { ...session, cwd, selectionId, ...(opened.has(session.sessionId) ? { alreadyOpen: true } : {}) };
    }));
    return { sessions: sessions.filter((session): session is NonNullable<typeof session> => Boolean(session)),
      ...(discovered.nextCursor ? { nextCursor: discovered.nextCursor } : {}) };
  }, requireSender);
  registerLocalRuntimeDetectionIpc(
    ipcMain,
    refreshClaudeInstallation,
    refreshCodexInstallation,
    requireSender,
  );

  registerNativeSessionImportIpc(ipcMain, {
    conversationWorkspaces, workspaceGrants, partnerWorkspaces,
    nativeBindings, singleChatHistory, conversationDeletions, studioRuntimeCatalog, partnerProfiles, writerLeases,
    resolveCodexDirectoryRuntime, availableImportedDirectory, importedCodexBinding,
  }, requireSender);

  registerNativeSessionHistoryIpc(ipcMain, {
    nativeBindings, conversationDeletions, partnerWorkspaces, importedCodexBinding, delegation,
    resolveImportedCodexRuntime, resolveCodexLifecycleRuntime,
  }, requireSender);

  registerCodexRuntimeQueryIpc(ipcMain, {
    studioRuntimeCatalog,
    importedCodexBinding,
    resolveImportedCodexRuntime,
    availableImportedDirectory,
    resolveCodexLifecycleRuntime,
    currentCodexInstallation,
    ensureCodexInstallation,
    refreshCodexInstallation,
  }, requireSender);

  registerNativeSessionLifecycleIpc(ipcMain, {
    importedCodexBinding, resolveImportedCodexRuntime, resolveCodexLifecycleRuntime,
    codexLifecycles: new CodexThreadLifecycleService({
      bindings: nativeBindings, history: singleChatHistory, deletions: conversationDeletions,
      importedRuntime: resolveImportedCodexRuntime,
      runtime: async partnerId => {
        const partner = studioRuntimeCatalog.partner(partnerId);
        if (!partner?.available || partner.runtime.kind !== 'local' || partner.runtime.adapterType !== 'codex_cli') throw new Error('CODEX_RUNTIME_SELECTION_REQUIRED');
        return resolveCodexDirectoryRuntime(partner.runtime.codexRuntimeId, partner.runtime.codexRuntimeEnvironment);
      },
    }),
  }, requireSender);

  registerWorkspaceGrantSelectionIpc(ipcMain, { workspaceGrants, grants, protectedRoots }, requireSender);

  registerClaudeSessionImportIpc(ipcMain, { nativeBindings, imports: nativeSessionImports }, requireSender);

  registerWorkspaceGrantRevocationIpc(ipcMain, { workspaceGrants, grants, extensionLaunchBackend, mcpConnections }, requireSender);

  registerPartnerWorkspaceIpc(ipcMain, partnerWorkspaces, requireSender);
  registerConversationWorkspaceIpc(ipcMain, conversationWorkspaces, requireSender);

  registerApiCredentialIpc(ipcMain, apiCredentialAccess, apiConnections, requireSender);
  registerChatGptOAuthIpc(ipcMain, chatGptOAuth, requireSender);

  registerApiConnectionsIpc(ipcMain, apiConnections, apiCredentialAccess, requireSender);
  const disposeApiConnectionProbe = registerApiConnectionProbeIpc(ipcMain, { apiConnections, apiProviders, configuredApiOptions }, requireSender);

  registerWebSearchCredentialIpc(ipcMain, credentials, BRAVE_SEARCH_CREDENTIAL_REF, requireSender);

  registerExtensionsIpc(ipcMain, apiExtensions, mcpConnections, requireSender);

  const partnerProfileService = new PartnerProfileService({
    prepareMemoryStorage, studioRuntimeCatalog, apiConnections, mcpConnections, diaryCatalog, wakeReadinessChanged,
    partnerProfiles, restoreBackgroundServices, memoryFallbackInventory, memoryFallbackScheduler,
    diaries, diaryScheduler, projectTaskOrchestrator, partnerRuntimePort, trashItem: directory => shell.trashItem(directory),
  });
  registerPartnerProfileRefreshIpc(ipcMain, partnerProfiles, requireSender);

  registerPartnerProfileIpc(ipcMain, { partnerProfileService, isUserProfileSeed, isPartnerProfileSeed }, requireSender);

  registerUserProfileIpc(ipcMain, { partnerProfiles, studioRuntimeCatalog, isUserProfileSeed }, requireSender);

  registerProfileDirectoryIpc(ipcMain, profileDataRoot, requireSender);
  const disposePartnerBundle = registerPartnerBundleIpc(ipcMain, new PartnerBundleService({
    profiles: partnerProfiles,
    memories: partnerMemories,
    extensions: apiExtensions,
    skills: new SkillPackageLoader(apiExtensions, protectedRoots),
    skillRoot: () => path.join(app.getPath('userData'), 'imported-partner-skills'),
    protectedRoots,
  }), protectedRoots, requireSender);

  registerPartnerDiaryIpc(ipcMain, { diaries, diarySettings, diaryCatalog, diaryScheduler, singleChatMessages }, requireSender);
  registerFeatherBoxIpc(ipcMain, new FeatherBoxStore(path.join(profileDataRoot, 'feather-box.v1.json')), requireSender);
  registerMemoryFallbackModelListIpc(ipcMain, memoryFallbackSettings, apiProviders, requireSender);
  registerMemoryFallbackSettingsIpc(ipcMain, {
    prepareMemoryStorage, memoryFallbackSettings, memoryFallbackScheduler, memoryFallbackInventory,
  }, requireSender);

  registerMemoryImportIpc(ipcMain, memoryImport, requireSender);

  const memoryBackupFilters = [{ name: '星丛伙伴记忆备份', extensions: ['gz'] }];
  registerMemoryBackupExportIpc(ipcMain, { partnerProfiles, partnerMemories, protectedRoots, memoryBackupFilters }, requireSender);
  const disposeMemoryBackupImport = registerMemoryBackupImportIpc(ipcMain, { partnerMemories, memoryBackupFilters }, requireSender);

  registerMemoryArchiveIpc(ipcMain, { partnerMemoryManagement, partnerMemories }, requireSender);

  registerApiSessionDeletionIpc(ipcMain, apiSessions, requireSender);

  registerSessionStatusIpc(ipcMain, sessionCommands, requireSender);
  registerSessionMaintenanceIpc(ipcMain, { sessionCommands, sessionCompactions }, requireSender);

  registerApiMessageIpc(ipcMain, { contextHandoff, withDelegationChatPriority, startApiRuntime, isAttachmentCapabilities }, requireSender);

  registerApiModelListIpc(ipcMain, { apiProviders, apiConnections, credentials, configuredApiOptions, chatGptOAuth }, requireSender);

  const existingThreads = createExistingThreadService({
    credentials, bridgeCursors, existingThreadWatches, messageAttachments, protectedRoots, hydrateManagedRuntimeProfile,
    runCoordinator, runtimeFactory, sendExistingThreadChanged,
    startRun: (adapter, command) => useLegacyRunPath ? startAdapterRun(adapter, command) : runCoordinator.start(adapter, command),
    onReply: onReply,
    observeUserTurn: (command, threadId, state) => externalPartnerTools.observeUserTurn(command, threadId, state),
  });
  registerExistingThreadIpc(ipcMain, credentials, existingThreads, requireSender);

  registerLocalMessageIpc(ipcMain, { contextHandoff, withDelegationChatPriority, startLocalRuntime }, requireSender);

  registerRunControlIpc(ipcMain, { runCoordinator, automationConfirmations }, requireSender);
  registerExternalThreadIpc(ipcMain, createExternalThreadService({
    credentials, runCoordinator,
    startRun: (adapter, command) => runCoordinator.start(adapter, command, { disposeAfter: true }),
  }), requireSender);

  const { automationAgentTools, externalAutomation } = createAutomationExecutionBridge({
    mail,
    automationConfirmations,
    automationHandles,
    automationService,
    automationStore,
    checkAutomation: checkAutomationWithMail,
    getWindow,
    projectExecutionPolicies,
    runCoordinator,
    singleChatMessages,
    startApiRuntime,
    startLocalRuntime,
    studioMcpAccess,
    studioMcpService,
    studioRooms,
    studioRuntimeCatalog,
    writerLeases,
  });
  studioMcpService.automation = externalAutomation;

  const delegationRuntime = createDelegationRuntimeBridge({
    nativeBindings,
    singleChatMessages,
    conversationDeletions,
    studioRuntimeCatalog,
    writerLeases,
    automationWorkspaceSignature: (partnerId, projectId, conversationId) => automationWorkspaceSignature(partnerId, projectId, conversationId),
    startApiRuntime,
    startLocalRuntime,
    runCoordinator,
    delegation,
  });
  delegationHandles.conversation = delegationRuntime.conversation;
  delegationHandles.delivery = delegationRuntime.delivery;

  const delegationStartup = app.whenReady().then(() => {
    if (restoreBackgroundServices && !useLegacyRunPath) delegationHandles.delivery?.start();
  });
  const automationStartup = app.whenReady().then(async () => { if (restoreBackgroundServices) {
    await qq.initialize().catch(() => console.error('QQ_STARTUP_FAILED; review QQ connection settings.'));
    await mail.initialize().catch(() => console.error('MAIL_STARTUP_RECOVERY_FAILED; email delivery requires review.'));
    await automationHandles.scheduler!.start();
  } }).catch(() => console.error('Automation startup requires storage review; no automatic replay.'));
  const unsubscribeAutomationWriters = writerLeases.subscribeAvailable(() => { if (restoreBackgroundServices) void automationHandles.scheduler?.tick(); });
  registerAutomationIpc(ipcMain, automationService, automationConfirmations, requireSender);

  return async () => {
    disposeMemoryBackupImport();
    disposePartnerBundle();
    unsubscribeUpdates?.(); options.updates?.dispose();
    notifications?.dispose();
    unsubscribeGeneralSettings();
    automationConfirmations.dispose();
    await automationStartup;
    await automationHandles.scheduler?.dispose();
    unsubscribeQQ(); await qq.dispose();
    unsubscribeMail(); await mail.dispose(); await mailParser.dispose();
    unsubscribeAutomationWriters();
    unsubscribeAutomations();
    disposeApiConnectionProbe();
    chatGptOAuth.dispose();
    antigravityModels.dispose();
    antigravitySessions.dispose();
    nativeSessionImports.dispose();
    await groupBridgeStartup.catch(() => undefined);
    await groupBridgeHost.dispose();
    await studioWakeControl.dispose();
    await studioMcpStartup;
    await studioMcpHost.dispose();
    externalPartnerTools.dispose();
    await studioWakeEvents.dispose();
    profileReloads.dispose();
    sessionCompactions.dispose();
    await mcpConnections.dispose();
    await diaryScheduler.dispose();
    await delegationStartup;
    unsubscribeDelegationLease();
    await delegationHandles.delivery?.close();
    delegation.close();
    unsubscribeFallbackInventory();
    memoryImport.dispose();
    await memoryFallbackScheduler.dispose();
    for (const channel of DESKTOP_INVOKE_CHANNELS) ipcMain.removeHandler(channel);
    unsubscribePartnerWorkspaces();
    unsubscribePartnerProfiles();
    unsubscribeProjectExecutionPolicies();
    unsubscribeProjectDomain();
    unsubscribeProjectTaskExecutions();
    unsubscribeProjectWorkRoles();
    unsubscribeProjectWorkflows();
    unsubscribeProjectWorkflowTemplates();
    unsubscribeProjectWorkflowGenerations();
    unsubscribeStudioRooms();
    unsubscribePartnerMemories();
    partnerProfiles.dispose();
    existingThreadWatches.clear();
    runCoordinator.clearIdempotency();
    await host.dispose();
    await messageAttachments.dispose();
    await singleChatHistory.flush();
    grants.clear();
  };
}
