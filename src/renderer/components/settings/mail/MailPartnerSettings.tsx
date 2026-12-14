import type { MailView } from '../../../../shared/mail';
import type { Partner } from '../../../types/domain';
import { SwitchInput } from '../../ui/SwitchInput';
import { MailReminderFields, type MailReminderDraft } from './MailReminderFields';

export function MailPartnerSettings({
  partners,
  partnerIds,
  view,
  value,
  disabled,
  onChange,
  onGrantChange,
}: {
  partners: Partner[];
  partnerIds: string[];
  view: Pick<MailView, 'targets' | 'backgroundEnabled'>;
  value: MailReminderDraft;
  disabled: boolean;
  onChange(value: MailReminderDraft): void;
  onGrantChange(partnerIds: string[]): void;
}) {
  return (
    <div className="mail-partner-settings">
      {partners.map((partner) => {
        const granted = partnerIds.includes(partner.id);
        const responsible = granted && value.partnerId === partner.id;
        return (
          <div className="mail-partner-row" role="group"
            aria-label={`${partner.publicIdentity.displayName}的邮箱权限`} key={partner.id}>
            <div className="mail-partner-cell">
              <strong>伙伴</strong>
              <label className="mail-switch-row">
                <span>
                  {partner.publicIdentity.displayName}
                  <small>
                    {partner.sourceMode === 'api_partner'
                      ? '直连伙伴'
                      : partner.sourceMode === 'local_cli' && partner.adapterType === 'codex_cli'
                        ? 'Codex' : 'Claude Code'}
                  </small>
                </span>
                <SwitchInput
                  aria-label={`授权 ${partner.publicIdentity.displayName}`}
                  checked={granted}
                  disabled={disabled}
                  onChange={(e) => onGrantChange(e.target.checked
                    ? [...partnerIds, partner.id]
                    : partnerIds.filter((id) => id !== partner.id))}
                />
              </label>
            </div>
            {responsible ? (
              <MailReminderFields view={view} value={value} disabled={disabled} onChange={onChange} />
            ) : (
              <div className="mail-partner-query-only">
                <small>{granted ? '可随时查信，由其他伙伴定时提醒。' : '开启后可授权这位伙伴查信。'}</small>
                {granted && <button className="text-button" disabled={disabled}
                  onClick={() => onChange({ ...value, partnerId: partner.id, target: '' })}>
                  交给 TA 提醒
                </button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
