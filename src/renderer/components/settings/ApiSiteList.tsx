import { Layers, Link2, Plus } from 'lucide-react';
import type { ApiService } from '../../../shared/apiConnections';
import deepSeekLogo from '../../assets/api-site-logos/deepseek.svg';
import openAiLogo from '../../assets/api-site-logos/openai.svg';
import siliconFlowLogo from '../../assets/api-site-logos/siliconflow.png';

const siteLogos: Partial<Record<string, string>> = {
  'preset-deepseek': deepSeekLogo,
  'preset-openai': openAiLogo,
  'preset-siliconflow': siliconFlowLogo,
};

export function ApiSiteList({ presets, customSites, selectedId, editing, onSelect, onAdd, oauthSites = [], onAddOAuth }: {
  oauthSites?: ApiService[];
  onAddOAuth?: () => void;
  presets: ApiService[];
  customSites: ApiService[];
  selectedId: string;
  editing: boolean;
  onSelect: (service: ApiService) => void;
  onAdd: () => void;
}) {
  const card = (site: ApiService, custom = false, oauth = false) => {
    const auth = oauth ? 'OAuth' : site.settings?.auth === 'none' ? '无需 Key' : 'API Key';
    const saved = auth === 'API Key' && Boolean(site.credentialRef);
    const logo = custom ? undefined : siteLogos[site.id];
    return <button className="api-site-card" type="button" key={site.id} aria-label={site.name}
      aria-description={saved ? '已保存 Key' : auth} aria-pressed={site.id === selectedId} disabled={editing} onClick={() => onSelect(site)}>
      <span className={`api-site-icon${custom ? ' is-custom' : ''}`} aria-hidden="true">
        {logo ? <img src={logo} alt="" width={24} height={24} /> : custom ? <Layers size={17} /> : <Link2 size={17} />}
      </span>
      <span className="api-site-card-content">
        <strong title={site.name}>{site.name}</strong>
        <span className="api-site-card-status" aria-hidden="true">
          <span className="api-site-auth">{auth}</span>
          {saved && <span className="api-site-saved">已保存</span>}
        </span>
      </span>
    </button>;
  };

  return <nav className="api-site-panel" aria-label="API 站点">
    <section aria-label="OAuth 登录">
      <h3>OAuth 登录</h3>
      <div className="api-site-grid">{oauthSites.map(site => card(site, false, true))}</div>
      {onAddOAuth ? <button className="secondary-button api-site-add" type="button" disabled={editing} onClick={onAddOAuth}><Plus size={15} />{oauthSites.length ? '添加 ChatGPT 账号' : 'ChatGPT'}</button> : <small>暂无可用站点</small>}
    </section>
    <section aria-label="API Key 连接">
      <h3>API Key 连接</h3>
      <div className="api-site-grid">
        {presets.map(site => card(site))}
        {customSites.map(site => card(site, true))}
      </div>
      <button className="secondary-button api-site-add" type="button" disabled={editing} onClick={onAdd}><Plus size={15} />自定义链接</button>
    </section>
  </nav>;
}
