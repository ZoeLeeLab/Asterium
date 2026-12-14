export function mailError(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  const known: Record<string, string> = {
    MAIL_ACCESS_DENIED: '此伙伴或对话没有该邮箱的读取权限。',
    MAIL_ACCOUNT_MISSING: '邮箱账号已移除。',
    MAIL_ACCOUNT_PAUSED: '邮箱已暂停，请先启用。',
    MAIL_AUTH_FAILED: '登录失败，请确认已开启 IMAP，并使用有效的客户端授权码。',
    MAIL_CONNECTION_FAILED: '暂时无法连接邮箱，请检查网络后重试。',
    MAIL_NEEDS_SYNC: '邮箱标识已变化，请重新同步基线后再启用提醒。',
    MAIL_MESSAGE_MISSING: '邮件已被移动或删除，请刷新列表。',
    MAIL_TOO_LARGE: '邮件正文过大，本次仅提供邮件信息。',
    MAIL_ACCOUNT_CONFLICT: '账号已变化，请重新打开设置。',
    MAIL_PLAN_CONFLICT: '提醒设置已变化，请重新打开。',
    MAIL_TARGET_UNAVAILABLE: '原对话不可用或绑定已变化，请重新选择。',
    MAIL_ACCOUNT_ASSIGNED: '此邮箱已加入另一组开启的提醒。',
    MAIL_CONSENT_REQUIRED: '开启前请确认允许所选伙伴读取邮件并使用模型额度。',
    MAIL_JOB_UNCERTAIN: '执行结果待确认，请先核对对话，不能直接重跑。',
    MAIL_BUSY: '邮箱正在处理另一项操作，请稍后再试。',
    MAIL_JOB_MISSING: '这项提醒任务已不存在。',
    MAIL_WORKER_FAILED: '邮件后台处理失败，请重试。',
    MAIL_REVISION_CHANGED: '邮箱授权或提醒设置已变化，本轮未继续投递。',
  };
  return known[code] ?? '邮箱操作未完成，请检查连接和设置后重试。';
}

// Provider exceptions may include server responses or credential material. Never attach
// the original exception as `cause` across IPC/tool boundaries or to a persisted job.
export function mailPublicError(error: unknown): Error {
  return new Error(mailError(error));
}
export function mailTransportError(code: 'MAIL_AUTH_FAILED' | 'MAIL_CONNECTION_FAILED'): Error {
  return new Error(code);
}
