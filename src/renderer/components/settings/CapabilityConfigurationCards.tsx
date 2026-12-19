import { useEffect, useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import type { ApiExtensionSummary } from '../../../shared/apiExtensions';
import { networkProviderIds, networkProviders, type CapabilityConfiguration } from './capabilityConfiguration';

export function CapabilityConfigurationCards({ onOpen }: { onOpen: (configuration: CapabilityConfiguration) => void }) {
  const [extensions, setExtensions] = useState<ApiExtensionSummary[]>([]);
  const [readFailed, setReadFailed] = useState(false);
  const [braveConfigured, setBraveConfigured] = useState<boolean>();
  const api = window.asteriumExtensions;
  const agents = window.asteriumAgents;

  useEffect(() => {
    let current = true;
    let request = 0;
    const refresh = () => {
      const attempt = ++request;
      void api?.get().then(value => {
        if (current && request === attempt) {
          setExtensions(value.extensions);
          setReadFailed(false);
        }
      }).catch(() => { if (current && request === attempt) setReadFailed(true); });
      void agents?.webSearchCredentialStatus?.().then(value => {
        if (current && request === attempt) setBraveConfigured(value.configured);
      }).catch(() => { if (current && request === attempt) setBraveConfigured(undefined); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { current = false; window.removeEventListener('focus', refresh); };
  }, [api, agents]);

  const serviceStatus = (entry: ApiExtensionSummary) => entry.enabled ? '已启用' : '已停用';
  const mcpEntries = extensions.filter(entry => entry.kind === 'mcp');
  const skillEntries = extensions.filter(entry => entry.kind === 'skill');
  const searchOrder = braveConfigured ? 'Brave Search → DuckDuckGo Lite → Bing RSS' : 'DuckDuckGo Lite → Bing RSS';
  return <section className="capability-configuration" aria-labelledby="partner-configurable-heading">
    <div className="capability-section-header"><h2 id="partner-configurable-heading">可配置能力</h2></div>
    {readFailed && <p data-feedback="error" className="form-error" role="status">暂时无法读取已保存的 MCP 和 Skills。重新打开能力中心可重试。</p>}
    <section className="capability-card-group" aria-labelledby="mcp-capability-heading">
      <header className="capability-card-group-heading">
        <h3 id="mcp-capability-heading">MCP</h3>
        <button className="secondary-button capability-add-button" type="button" onClick={() => onOpen({ kind: 'mcp', selection: 'new' })}><Plus size={14} />添加 MCP</button>
      </header>
      <div className="built-in-capability-grid">
        <ConfigurationCard title="群聊接入" summary="每群独立线程的群聊连接，以及旧群聊兼容。" onOpen={() => onOpen({ kind: 'studio-mcp' })} />
        <ConfigurationCard title="单聊工具" summary="为接回伙伴配置文件交付、委派和单聊工具凭据。" onOpen={() => onOpen({ kind: 'partner-tools' })} />
        {mcpEntries.map(entry => <ConfigurationCard key={entry.id}
          title={entry.name} summary={entry.configuration.type === 'mcp_stdio' ? '本地进程 · stdio' : 'HTTP 服务 · Streamable HTTP'}
          status={serviceStatus(entry)} onOpen={() => onOpen({ kind: 'mcp', selection: { id: entry.id } })} />)}
      </div>
    </section>
    <section className="capability-card-group" aria-labelledby="skills-capability-heading">
      <header className="capability-card-group-heading">
        <h3 id="skills-capability-heading">Skills</h3>
        <button className="secondary-button capability-add-button" type="button" onClick={() => onOpen({ kind: 'skills', selection: 'new' })}><Plus size={14} />添加 Skill</button>
      </header>
      {skillEntries.length > 0 ? <div className="built-in-capability-grid">
        {skillEntries.map(entry => <ConfigurationCard key={entry.id}
          title={entry.name} summary="本地技能包" status={serviceStatus(entry)}
          onOpen={() => onOpen({ kind: 'skills', selection: { id: entry.id } })} />)}
      </div> : <p className="capability-group-note">暂无已添加的 Skill。</p>}
    </section>
    <section className="capability-card-group" aria-labelledby="service-connections-heading">
      <h3 id="service-connections-heading">服务连接</h3>
      <div className="built-in-capability-grid"><ConfigurationCard title="QQ" summary="绑定 QQ 机器人，在私聊里继续和星丛伙伴聊天。" onOpen={() => onOpen({ kind: 'qq' })} /><ConfigurationCard title="邮箱" summary="连接 QQ / 163 邮箱，授权伙伴查信与定时提醒。" onOpen={() => onOpen({ kind: 'mail' })} /></div>
    </section>
    <section className="capability-card-group" aria-labelledby="network-capability-heading">
      <h3 id="network-capability-heading">网络配置</h3>
      <p className="capability-group-note">内置搜索顺序 · {searchOrder}。百度搜索通过 MCP 单独绑定。</p>
      <div className="built-in-capability-grid">
        {networkProviderIds.map(provider => {
          const configurable = provider === 'brave' || provider === 'baidu';
          const summary = configurable ? networkProviders[provider].connection : `${networkProviders[provider].connection} · ${networkProviders[provider].host}`;
          return <ConfigurationCard key={provider} title={networkProviders[provider].title} summary={summary}
            status={provider === 'brave' ? braveConfigured ? '已配置 Key' : '配置后优先使用' : provider === 'baidu' ? 'MCP 模板' : '自动连接'}
            onOpen={configurable ? () => onOpen({ kind: 'network', provider }) : undefined} />;
        })}
      </div>
    </section>
  </section>;
}

function ConfigurationCard({ title, summary, status, onOpen }: {
  title: string;
  summary: string;
  status?: string;
  onOpen?: () => void;
}) {
  const contents = <>
    <strong>{title}</strong>
    {onOpen && <ArrowUpRight size={16} aria-hidden="true" />}
    <span className="built-in-capability-summary">{summary}</span>
    {status && <small>{status}</small>}
  </>;
  const className = 'built-in-capability configuration-card';
  return onOpen ? <button className={className} type="button" aria-label={title} onClick={onOpen}>{contents}</button>
    : <article className={className} aria-label={title}>{contents}</article>;
}
