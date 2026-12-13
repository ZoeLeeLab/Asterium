import type { StudioMcpCredential } from '../../../shared/studioMcp';
import type { Partner } from '../../types/domain';

export function StudioMcpCredentials({ credentials, partners, single, busy, onRevoke }: {
  credentials: StudioMcpCredential[];
  partners: Partner[];
  single: boolean;
  busy: boolean;
  onRevoke: (credential: StudioMcpCredential, name: string) => void;
}) {
  const scope = single ? '单聊工具' : '旧群聊';
  const matching = credentials.filter(item => Boolean(item.singleChat) === single);
  const active = matching.filter(item => !item.revokedAt), revoked = matching.filter(item => item.revokedAt);
  const list = (items: StudioMcpCredential[]) => <ul className="studio-mcp-credentials">{items.map(credential => {
    const name = partners.find(partner => partner.id === credential.partnerId)?.publicIdentity.displayName ?? '已移除伙伴';
    return <li key={credential.credentialId}>
      <span>{name} · {scope} · {credential.revokedAt ? '已撤销' : '有效凭据'}<small>创建时间：{Number.isFinite(Date.parse(credential.createdAt)) ? new Date(credential.createdAt).toLocaleString() : '未记录'} · 凭据标识：{credential.credentialId.slice(-8)}</small></span>
      {!credential.revokedAt && <button className="text-button text-button--danger" type="button" disabled={busy} aria-label={`撤销${scope}凭据 ${credential.credentialId}`} onClick={() => onRevoke(credential, name)}>撤销此{scope}凭据</button>}
    </li>;
  })}</ul>;
  return <section aria-label={`${scope}凭据`}>
    <h4>已登记的{scope}凭据</h4>
    {active.length ? list(active) : <p>暂无有效的{scope}凭据。已撤销的凭据不能恢复，需要时请重新生成。</p>}
    {revoked.length > 0 && <details><summary>已撤销的{scope}凭据（{revoked.length}）</summary>{list(revoked)}</details>}
  </section>;
}
