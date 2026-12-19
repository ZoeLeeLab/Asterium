import type { DesktopBridge } from '../shared/desktopBridge';

declare global {
  interface Window {
    asteriumQQ?: DesktopBridge['asteriumQQ'];
    asteriumMail?: DesktopBridge['asteriumMail'];
    asteriumGroupBridge?: DesktopBridge['asteriumGroupBridge'];
    asteriumPartnerTools?: DesktopBridge['asteriumPartnerTools'];
    asteriumNotificationCards?: import('../shared/notificationCards').AsteriumNotificationCardsApi;
    asteriumStartup?: import('../shared/startupWindow').AsteriumMainStartupApi;
    asteriumSplash?: import('../shared/startupWindow').AsteriumSplashApi;
    asteriumDelegation?: {
      list(conversationId: string): Promise<import('../main/runtime/PartnerDelegation').DelegationBatchView[]>;
      interruptWait(conversationId: string): Promise<boolean>;
      control(conversationId: string, taskId: string, action: 'cancel' | 'retry'): Promise<void>;
    };
    asteriumStorage?: DesktopBridge['asteriumStorage'];
    asteriumEnvironment?: DesktopBridge['asteriumEnvironment'];
    asteriumUpdates?: DesktopBridge['asteriumUpdates'];
    asteriumDesktopNavigation?: DesktopBridge['asteriumDesktopNavigation'];
    asteriumGeneralSettings?: DesktopBridge['asteriumGeneralSettings'];
    asteriumAutomations?: DesktopBridge['asteriumAutomations'];
    asteriumStudioMcp?: DesktopBridge['asteriumStudioMcp'];
    asteriumStudioWake?: DesktopBridge['asteriumStudioWake'];
    asteriumExtensions?: DesktopBridge['asteriumExtensions'];
    asteriumPartnerDiary?: DesktopBridge['asteriumPartnerDiary'];
    asteriumFeatherBox?: DesktopBridge['asteriumFeatherBox'];
    asteriumMemoryFallback?: DesktopBridge['asteriumMemoryFallback'];
    asteriumAppearance?: DesktopBridge['asteriumAppearance'];
    asteriumAgents?: DesktopBridge['asteriumAgents'];
    asteriumArtifacts?: DesktopBridge['asteriumArtifacts'];
    asteriumAttachments?: DesktopBridge['asteriumAttachments'];
    asteriumProjects?: DesktopBridge['asteriumProjects'];
    asteriumStudio?: DesktopBridge['asteriumStudio'];
    asteriumStudioNotes?: DesktopBridge['asteriumStudioNotes'];
    asteriumProjectNotebooks?: DesktopBridge['asteriumProjectNotebooks'];
    asteriumContextHandoff?: import('../shared/contextHandoff').ContextHandoffApi;
    asteriumMemory?: DesktopBridge['asteriumMemory'];
    asteriumNativeBindings?: DesktopBridge['asteriumNativeBindings'];
    asteriumConversations?: DesktopBridge['asteriumConversations'];
  }
}

export * from '../shared/desktopBridge';
