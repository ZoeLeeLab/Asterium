import { Plus, X } from 'lucide-react';
import { automationTargetKey } from '../../../../shared/automations';
import type { MailView } from '../../../../shared/mail';

export interface MailReminderDraft {
  partnerId: string;
  target: string;
  times: string[];
}
export function MailReminderFields({
  view,
  value,
  disabled,
  onChange,
}: {
  view: Pick<MailView, 'targets' | 'backgroundEnabled'>;
  value: MailReminderDraft;
  disabled: boolean;
  onChange(value: MailReminderDraft): void;
}) {
  const targets = view.targets.filter((t) => t.target.partnerId === value.partnerId);
  return (
    <>
      <label className="mail-reminder-target">
        接收消息窗口
        <select
          value={value.target}
          disabled={disabled}
          onChange={(e) => {
            onChange({ ...value, target: e.target.value });
          }}
        >
          <option value="">选择与这位伙伴的已有单聊</option>
          {targets.map((t) => (
            <option key={automationTargetKey(t.target)} value={automationTargetKey(t.target)} disabled={!t.available}>
              {t.label}
              {!t.available ? ' · 暂不可用' : ''}
            </option>
          ))}
        </select>
      </label>
      <div className="mail-reminder-schedule">
        <strong>提醒时间</strong>
        <div className="mail-times">
          {value.times.map((time, index) => (
            <div key={index}>
              <input
                type="time"
                aria-label={`提醒时间 ${index + 1}`}
                value={time}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ ...value, times: value.times.map((t, n) => (n === index ? e.target.value : t)) })
                }
              />
              <button
                className="text-button"
                aria-label={`移除时间 ${index + 1}`}
                disabled={disabled || value.times.length < 2}
                onClick={() => onChange({ ...value, times: value.times.filter((_, n) => n !== index) })}
              >
                <X size={14} />
              </button>
            </div>
          ))}
          <button
            className="text-button"
            disabled={disabled || value.times.length >= 12}
            onClick={() => onChange({ ...value, times: [...value.times, '21:00'] })}
          >
            <Plus size={14} />
            添加时间
          </button>
        </div>
      </div>
      {!view.backgroundEnabled && (
        <p className="mail-hint mail-partner-row-hint" role="status">
          当前测试模式没有启动后台调度，设置会保留；后台调度启动后才会按时检查。
        </p>
      )}
    </>
  );
}
