export function qqError(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  const errors: Record<string, string> = {
    QQ_CONFLICT: '设置已变化，请刷新后再试。',
    QQ_DUPLICATE_APP: '这个机器人已添加，请编辑已有连接。',
    QQ_SECRET_REQUIRED: '请填写 AppSecret。',
    QQ_TARGET_UNAVAILABLE: '原对话或线程已变化，请重新选择接收对话。',
    QQ_ACCESS_DENIED: 'QQ 绑定或授权已变化，本次消息已停止处理。',
    QQ_QUEUE_FULL: '待处理消息较多，请稍后再试。',
    QQ_JOB_UNCERTAIN: '执行或发送结果待确认，请先核对原对话与 QQ。',
    QQ_BACKGROUND_DISABLED: '当前实例未开启后台服务，配置已保留。',
    QQ_EMPTY_RESULT: '伙伴没有返回可发送的文字，请查看星丛原对话。',
    QQ_MESSAGE_TOO_LARGE: '消息或回复过长，请在星丛查看。',
    QQ_PAIR_UNAVAILABLE: '请先启用机器人连接，再生成绑定口令。',
  };
  return (
    errors[code] ??
    'QQ 操作未完成，请检查 AppID、AppSecret、网络和机器人后台状态后重试。'
  );
}

// Provider failures may carry credentials. Do not carry their cause or stack
// across IPC or into public/persisted diagnostics.
export function qqPublicError(error: unknown): Error {
  return Error(qqError(error));
}
