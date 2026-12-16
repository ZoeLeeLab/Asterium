import { McpSettingsView } from '../extensions/McpSettingsView';
import { SkillSettingsView } from '../extensions/SkillSettingsView';
import type { Partner } from '../../types/domain';
import type { CapabilityConfiguration } from './capabilityConfiguration';
import { StudioMcpSettings } from './StudioMcpSettings';
import { StudioWakeSettings } from './StudioWakeSettings';
import { GroupBridgeSettings } from './GroupBridgeSettings';
import { WebSearchSecurityView } from './WebSearchSecurityView';
import { QQSettingsView } from './qq/QQSettingsView';
import { MailSettingsView } from './mail/MailSettingsView';

export function CapabilityConfigurationDetail({ configuration, partners, onDirtyChange, onOpen }: {
  configuration: CapabilityConfiguration;
  partners: Partner[];
  onDirtyChange: (dirty: boolean) => void;
  onOpen?: (configuration: CapabilityConfiguration) => void;
}) {
  if (configuration.kind === 'mcp') return <McpSettingsView partners={partners} onDirtyChange={onDirtyChange} initialSelection={configuration.selection} />;
  if (configuration.kind === 'skills') return <SkillSettingsView partners={partners} onDirtyChange={onDirtyChange} initialSelection={configuration.selection} />;
  if (configuration.kind === 'studio-mcp') return window.asteriumGroupBridge || window.asteriumStudioMcp || window.asteriumStudioWake
    ? <div className="studio-capability-settings">
      <GroupBridgeSettings partners={partners} onDirtyChange={onDirtyChange} />
      <details className="connection-legacy"><summary>旧群聊兼容</summary>
      <p>仅供尚未切换新连接的群使用。这里没有单聊工具凭据，撤销旧群聊凭据不会撤销单聊工具。</p>
      <StudioMcpSettings partners={partners} mode="legacy" onOpenService={() => onOpen?.({ kind: 'studio-service' })} />
      <StudioWakeSettings partners={partners} />
      </details>
    </div>
    : <p>请在星丛桌面应用中配置群聊连接。</p>;
  if (configuration.kind === 'partner-tools') return <StudioMcpSettings partners={partners} mode="single" onOpenService={() => onOpen?.({ kind: 'studio-service' })} />;
  if (configuration.kind === 'studio-service') return <StudioMcpSettings partners={partners} mode="service" onDirtyChange={onDirtyChange} />;
  if (configuration.kind === 'qq') return <QQSettingsView onDirtyChange={onDirtyChange} />;
  if (configuration.kind === 'mail') return <MailSettingsView partners={partners} onDirtyChange={onDirtyChange} />;
  switch (configuration.provider) {
    case 'brave': return <WebSearchSecurityView onDirtyChange={onDirtyChange} />;
    case 'baidu': return <>
      <p className="capability-network-note">在百度千帆控制台复制搜索工具的 Streamable HTTP 地址，并填写千帆 API Key。保存后可测试连接并绑定 API 伙伴。</p>
      <McpSettingsView partners={partners} onDirtyChange={onDirtyChange} initialSelection="baidu" />
    </>;
  }
}
