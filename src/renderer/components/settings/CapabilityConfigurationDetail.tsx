import { McpSettingsView } from '../extensions/McpSettingsView';
import { SkillSettingsView } from '../extensions/SkillSettingsView';
import type { Partner } from '../../types/domain';
import type { CapabilityConfiguration } from './capabilityConfiguration';
import { StudioMcpSettings } from './StudioMcpSettings';
import { StudioWakeSettings } from './StudioWakeSettings';
import { GroupBridgeSettings } from './GroupBridgeSettings';
import { WebSearchSecurityView } from './WebSearchSecurityView';

export function CapabilityConfigurationDetail({ configuration, partners, onDirtyChange }: {
  configuration: CapabilityConfiguration;
  partners: Partner[];
  onDirtyChange: (dirty: boolean) => void;
}) {
  if (configuration.kind === 'mcp') return <McpSettingsView partners={partners} onDirtyChange={onDirtyChange} initialSelection={configuration.selection} />;
  if (configuration.kind === 'skills') return <SkillSettingsView partners={partners} onDirtyChange={onDirtyChange} initialSelection={configuration.selection} />;
  if (configuration.kind === 'studio-mcp') return window.asteriumGroupBridge || window.asteriumStudioMcp || window.asteriumStudioWake
    ? <div className="studio-capability-settings">
      <GroupBridgeSettings partners={partners} onDirtyChange={onDirtyChange} />
      <details><summary>旧群聊 MCP 与 Wake 接入</summary>
      <StudioMcpSettings partners={partners} initiallyOpen />
      <StudioWakeSettings partners={partners} />
      </details>
    </div>
    : <p>请在星丛桌面应用中配置群聊 MCP。</p>;
  switch (configuration.provider) {
    case 'brave': return <WebSearchSecurityView onDirtyChange={onDirtyChange} />;
    case 'baidu': return <>
      <p className="capability-network-note">在百度千帆控制台复制搜索工具的 Streamable HTTP 地址，并填写千帆 API Key。保存后可测试连接并绑定 API 伙伴。</p>
      <McpSettingsView partners={partners} onDirtyChange={onDirtyChange} initialSelection="baidu" />
    </>;
  }
}
