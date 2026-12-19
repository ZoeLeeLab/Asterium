import type { TurnOperationCategory } from '../../types/domain';
import type { ToolSemantic } from './toolPresentation';

export function runtimeOperationLabel(category: TurnOperationCategory, semantic: ToolSemantic, state: 'running' | 'success' | 'failure', partnerName: string, files: string[], fileWriteKind?: 'create' | 'modify' | 'mixed', workspaceAction?: string, failureLabel?: string) {
  if (state === 'failure' && failureLabel) return failureLabel;
  const subject = files.length === 1 ? files[0] : files.length > 1 ? `${files.length} 个文件` : '文件';
  const phrase = (running: string, success: string, failure: string) => `${partnerName}${state === 'running' ? running : state === 'failure' ? failure : success}`;
  if (semantic === 'mail_accounts' || semantic === 'mail_search' || semantic === 'mail_read' || semantic === 'search') {
    // This change only clarifies running/completed operations; retain the prior generic failures.
    if (state === 'failure') return category === 'mcp' ? '工具使用失败' : '没有处理好';
    const labels = {
      mail_accounts: ['正在看看有哪些邮箱…', '看过邮箱列表了'],
      mail_search: ['正在翻找邮件…', '查完邮件了'],
      mail_read: ['正在翻看邮件…', '看完邮件了'],
      search: ['正在搜索资料…', '查完资料了'],
    };
    return partnerName + labels[semantic][state === 'running' ? 0 : 1];
  }
  if (semantic === 'group_directory') return phrase('正在查看群聊成员…', '看完群聊成员了', '没能查看群聊成员');
  if (semantic === 'group_history') return phrase('正在翻看群聊记录…', '看完群聊记录了', '没能查看群聊记录');
  if (semantic === 'notebook') return workspaceAction === 'list' || workspaceAction === 'read'
    ? phrase('正在翻看项目笔记…', '看完项目笔记了', '没能查看项目笔记')
    : workspaceAction === 'append' || workspaceAction === 'replace'
      ? phrase('正在整理项目笔记…', '把项目笔记整理好了', '没能整理好项目笔记') : genericToolLabel(state, partnerName);
  if (semantic === 'task_contract') {
    if (workspaceAction === 'context') return phrase('正在确认任务要求…', '确认好了任务要求', '没能确认任务要求');
    if (workspaceAction === 'submit_handoff') return phrase('正在提交任务成果…', '提交了任务成果', '没能提交任务成果');
    if (workspaceAction === 'submit_review') return phrase('正在提交复核结果…', '提交了复核结果', '没能提交复核结果');
    return genericToolLabel(state, partnerName);
  }
  if (semantic === 'automation') {
    const labels: Record<string, [string, string, string]> = {
      list: ['正在查看任务…', '看完任务了', '没能查看任务'],
      create: ['正在安排任务…', '把任务安排好了', '没能安排好任务'],
      update: ['正在调整任务…', '把任务调整好了', '没能调整好任务'],
      pause: ['正在暂停任务…', '暂停了任务', '没能暂停任务'],
      resume: ['正在重新启用任务…', '重新启用了任务', '没能重新启用任务'],
      remove: ['正在移除任务…', '移除了任务', '没能移除任务'],
    };
    const selected = labels[workspaceAction ?? ''];
    return selected ? phrase(...selected) : genericToolLabel(state, partnerName);
  }
  if (semantic === 'mcp_install') return phrase('正在登记并绑定 MCP…', '已登记并绑定 MCP', '没能登记 MCP');
  if (semantic === 'skill_run') return phrase('正在运行扩展能力脚本…', '运行完扩展能力脚本了', '没能运行扩展能力脚本');
  if (semantic === 'directory_list') return state === 'running' ? `${partnerName}正在看看目录…` : state === 'failure' ? `${partnerName}没能看完目录` : `${partnerName}看完目录了`;
  if (semantic === 'local_search') return state === 'running' ? `${partnerName}正在找本地文件…` : state === 'failure' ? `${partnerName}没找到相关文件` : `${partnerName}找到相关文件了`;
  if (semantic === 'delete') return state === 'running' ? `${partnerName}正在删除${files.length ? ` ${subject}` : ''}…` : state === 'failure' ? `${partnerName}没能删除${files.length ? ` ${subject}` : '这项内容'}` : `${partnerName}把${files.length ? ` ${subject} ` : '这项内容'}删掉了`;
  if (semantic === 'image_generation') return state === 'running' ? `${partnerName}正在画图…` : state === 'failure' ? `${partnerName}没能画完图片` : `${partnerName}把图片画好了`;
  if (semantic === 'collaboration') return state === 'running' ? `${partnerName}正在找小弟一起处理…` : state === 'failure' ? `${partnerName}和小弟没能处理完` : `${partnerName}和小弟一起处理好了`;
  if (semantic === 'delegate_dispatch') return phrase('正在派出小弟…', '派出小弟了', '没能派出小弟');
  if (semantic === 'delegate_wait') return phrase('正在等小弟汇报…', '结束了前台等待', '没能继续等待汇报');
  if (semantic === 'extension') return state === 'running' ? `${partnerName}正在使用扩展能力…` : state === 'failure' ? '扩展能力没有完成' : `${partnerName}使用扩展能力处理好了`;
  if (semantic === 'message_send') return state === 'running' ? `${partnerName}正在发送消息…` : state === 'failure' ? '消息没有发出去' : `${partnerName}把消息发出去了`;
  if (semantic === 'reminder_create') return state === 'running' ? `${partnerName}正在创建提醒…` : state === 'failure' ? '提醒没有创建成功' : `${partnerName}把提醒创建好了`;
  if (semantic === 'workspace') {
    if (workspaceAction === 'add') return state === 'running' ? `${partnerName}正在加入工作区…` : state === 'failure' ? `${partnerName}没能加入工作区` : `${partnerName}加入了工作区`;
    if (workspaceAction === 'remove') return state === 'running' ? `${partnerName}正在从工作区移除…` : state === 'failure' ? `${partnerName}没能从工作区移除` : `${partnerName}从工作区移除了`;
  }
  if (category === 'file_write' && fileWriteKind === 'create') return state === 'running' ? `${partnerName}正在埋头写 ${subject}…` : state === 'failure' ? `${partnerName}没能写完 ${subject}` : `${partnerName}把 ${subject} 写好了`;
  if (category === 'file_write' && fileWriteKind === 'mixed') return state === 'running' ? `${partnerName}正在处理 ${subject}…` : state === 'failure' ? `${partnerName}没能处理完 ${subject}` : `${partnerName}处理完了 ${subject}`;
  if (category === 'file_write') return state === 'running' ? `${partnerName}正在整理 ${subject}…` : state === 'failure' ? `${partnerName}没能修改 ${subject}` : `${partnerName}把 ${subject} 重新整理好了`;
  if (category === 'file_read') return state === 'running' ? `${partnerName}正在翻看 ${subject}…` : state === 'failure' ? `${partnerName}没能查看 ${subject}` : `${partnerName}看完 ${subject} 了`;
  if (category === 'web' || semantic === 'web') return state === 'running' ? `${partnerName}正在上网冲浪…` : state === 'failure' ? '没有找到需要的资料' : `${partnerName}冲浪回来了`;
  if (category === 'command') return state === 'running' ? `${partnerName}正在敲命令…` : state === 'failure' ? '电脑操作没有完成' : `${partnerName}运行完命令了`;
  if (category === 'computer') return state === 'running' ? `${partnerName}正在电脑里捣鼓…` : state === 'failure' ? '电脑操作没有完成' : `${partnerName}从电脑里忙完回来了`;
  if (category === 'mcp') return genericToolLabel(state, partnerName);
  return state === 'running' ? '正在处理…' : state === 'failure' ? '没有处理好' : '处理好了';
}

function genericToolLabel(state: 'running' | 'success' | 'failure', partnerName: string) {
  return state === 'running' ? `${partnerName}正在使用工具…` : state === 'failure' ? '工具使用失败' : '工具使用完成';
}
