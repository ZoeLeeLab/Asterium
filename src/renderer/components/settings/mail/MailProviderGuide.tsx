import type { MailAccountInput } from '../../../../shared/mail';

export function MailProviderGuide({ provider }: { provider: MailAccountInput['provider'] }) {
  const qq = provider === 'qq';
  return (
    <aside className="mail-provider-guide" aria-label="邮箱连接方法">
      <strong>连接方法</strong>
      <ol>
        <li>
          {qq ? (
            <>
              打开{' '}
              <a href="https://mail.qq.com/" target="_blank" rel="noreferrer">
                QQ 邮箱网页版
              </a>
              ，进入「设置 → 账号与安全 → 安全设置」（旧版为「设置 → 账户」）。
            </>
          ) : (
            <>
              打开{' '}
              <a href="https://mail.163.com/" target="_blank" rel="noreferrer">
                163 邮箱网页版
              </a>
              ，进入「设置 → POP3/SMTP/IMAP」。
            </>
          )}
        </li>
        <li>
          {qq
            ? '找到 POP3/IMAP/SMTP 等服务，开启 IMAP/SMTP，按提示完成安全验证并生成授权码。'
            : '开启 IMAP/SMTP 服务，在「授权密码管理」点击「新增授权密码」，按提示完成安全验证。'}
        </li>
        <li>在下方填写邮箱地址和生成的授权码，再点击「连接并保存」。</li>
      </ol>
    </aside>
  );
}
