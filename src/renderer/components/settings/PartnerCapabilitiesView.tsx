import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Boxes } from 'lucide-react';
import type { Partner } from '../../types/domain';
import { BuiltInCapabilityCard } from './BuiltInCapabilityCard';
import { CapabilityConfigurationCards } from './CapabilityConfigurationCards';
import { CapabilityConfigurationDetail } from './CapabilityConfigurationDetail';
import { networkProviders, type CapabilityConfiguration } from './capabilityConfiguration';
import { partnerBuiltInCapabilities, type CapabilitySource } from './partnerBuiltInCapabilities';
import { SegmentedControl } from '../ui/SegmentedControl';

const capabilitySources = [
  { id: 'local_cli', label: '本地伙伴' },
  { id: 'api_partner', label: 'API 伙伴' },
  { id: 'existing_thread', label: '接回伙伴' },
] as const;

const shortcutConfigurations = {
  mcp: { kind: 'mcp' },
  skills: { kind: 'skills' },
  security: { kind: 'network', provider: 'brave' },
  qq: { kind: 'qq' },
  mail: { kind: 'mail' },
} as const satisfies Record<string, CapabilityConfiguration>;

export type CapabilitySettingsTab = keyof typeof shortcutConfigurations;

export function isCapabilitySettingsTab(value: string): value is CapabilitySettingsTab {
  return Object.hasOwn(shortcutConfigurations, value);
}

function detailTitle(configuration: CapabilityConfiguration) {
  switch (configuration.kind) {
    case 'mcp': return 'MCP';
    case 'skills': return 'Skills';
    case 'studio-mcp': return '群聊接入';
    case 'partner-tools': return '单聊工具';
    case 'studio-service': return 'MCP 工具服务';
    case 'qq': return 'QQ';
    case 'mail': return '邮箱';
    case 'network': return networkProviders[configuration.provider].title;
  }
}

export function PartnerCapabilitiesView({ partners, shortcut, onBackToOverview, requestNavigation, onDirtyChange }: {
  partners: Partner[];
  shortcut?: CapabilitySettingsTab;
  onBackToOverview: () => void;
  requestNavigation: (action: () => void) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [source, setSource] = useState<CapabilitySource>('local_cli');
  const [detail, setDetail] = useState<CapabilityConfiguration>();
  const [detailTrail, setDetailTrail] = useState<CapabilityConfiguration[]>([]);
  const scrollArea = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const overviewScroll = useRef(0);
  const activeConfiguration = detail ?? (shortcut ? shortcutConfigurations[shortcut] : undefined);
  const inDetail = Boolean(activeConfiguration);
  const capabilities = partnerBuiltInCapabilities(source, partners);

  useLayoutEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = inDetail ? 0 : overviewScroll.current;
    if (inDetail) backButton.current?.focus({ preventScroll: true });
  }, [inDetail, activeConfiguration]);

  const openDetail = (configuration: CapabilityConfiguration) => requestNavigation(() => {
    overviewScroll.current = scrollArea.current?.scrollTop ?? 0;
    setDetailTrail([]);
    setDetail(configuration);
  });
  const openRelated = (configuration: CapabilityConfiguration) => requestNavigation(() => {
    if (activeConfiguration) setDetailTrail(trail => [...trail, activeConfiguration]);
    setDetail(configuration);
  });
  const returnToOverview = () => requestNavigation(() => {
    const parent = detailTrail.at(-1);
    if (parent) { setDetail(parent); setDetailTrail(trail => trail.slice(0, -1)); return; }
    setDetail(undefined);
    if (shortcut) onBackToOverview();
  });

  return <>
    <header className="settings-heading partner-capability-heading">
      <div><span><Boxes size={24} /></span><div><h1>伙伴能力中心</h1><p>查看不同接入方式的能力，为伙伴配置所需的扩展。</p></div></div>
    </header>
    <div className="partner-capability-center" ref={scrollArea}>
      {activeConfiguration ? <section className={`capability-config-panel${activeConfiguration.kind === 'mail' ? ' capability-config-panel--mail' : activeConfiguration.kind === 'qq' ? ' capability-config-panel--qq' : ''}`} aria-labelledby="capability-detail-heading">
        <button className="secondary-button capability-detail-back" type="button" ref={backButton} onClick={returnToOverview}><ArrowLeft size={16} />{detailTrail.length ? `返回${detailTitle(detailTrail.at(-1)!)}` : '返回能力中心'}</button>
        <h2 id="capability-detail-heading">{detailTitle(activeConfiguration)}</h2>
        <CapabilityConfigurationDetail configuration={activeConfiguration} partners={partners} onDirtyChange={onDirtyChange} onOpen={openRelated} />
      </section> : <>
        <section aria-labelledby="partner-built-in-heading">
          <div className="capability-section-header">
            <h2 id="partner-built-in-heading">内置能力</h2>
            <SegmentedControl label="伙伴接入方式" value={source} options={capabilitySources.map(item => ({ value: item.id, label: item.label }))} onChange={setSource} />
          </div>
          <div className="built-in-capability-grid">
            {capabilities.map(card => <BuiltInCapabilityCard key={card.id} card={card} />)}
          </div>
        </section>
        <CapabilityConfigurationCards onOpen={openDetail} />
      </>}
    </div>
  </>;
}
