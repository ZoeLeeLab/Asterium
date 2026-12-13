import { isExternalThreadProvider } from '../../../shared/externalThreads';
import type { Partner } from '../../types/domain';
import { apiBuiltInCapabilities } from './apiBuiltInCapabilities';

export type CapabilitySource = Partner['sourceMode'];

export interface BuiltInCapability {
  id: string;
  title: string;
  summary: string;
  origin?: string;
  toolNames?: string[];
  detail: string;
}

const localCapabilities: BuiltInCapability[] = [
  { id: 'asterium_list_rooms', title: '群聊目录', summary: '查看自己已加入的群聊、成员和发言规则。', origin: '星丛 · Codex / Claude Code', toolNames: ['asterium_list_rooms'], detail: '通过已有星丛工具注册提供。Codex 在新会话创建时注册；旧原线程不会为补工具被重建。只读已加入群聊，不修改原生配置或审批。' },
  { id: 'asterium_read_history', title: '群聊历史', summary: '分页查看已授权群聊的公开内容，支持超长消息分块。', origin: '星丛 · Codex / Claude Code', toolNames: ['asterium_read_history'], detail: '通过已有星丛工具注册提供。Codex 在新会话创建时注册；旧原线程不会为补工具被重建。只读已加入群聊，不修改原生配置或审批。' },
  { id: 'local-chat', title: '文字对话与停止', summary: '通过本机 CLI 收发文字，停止当前回复。', origin: '本地通用', detail: '星丛通过对应的本地接入方式收取回复，账号登录由各 CLI 管理。' },
  { id: 'local-root', title: '伙伴主工作区', summary: '为伙伴选择启动目录。', origin: '本地通用', detail: '主工作区是伙伴打开对话时的起点。文件访问仍受接入方与对话权限约束。' },
  { id: 'codex-threads', title: '接回 Codex 线程', summary: '导入并续聊本机已有的 Codex 线程。', origin: '来自 Codex', detail: '选择已有线程后按其原生会话标识续聊。星丛可在已连接的线程历史中搜索。' },
  { id: 'codex-model', title: '单聊模型与思考强度', summary: '在伙伴卡里按对话调整模型和思考强度。', origin: '来自 Codex', detail: '模型选项由当前绑定的 Codex 运行时提供。更新后从下一轮开始使用。' },
  { id: 'claude-session', title: '导入 Claude Code 会话', summary: '选择本机的一条已有会话继续。', origin: '来自 Claude Code', detail: '从已授权的会话文件导入，后续对话继续交给同一个原生会话。' },
  { id: 'antigravity-acp', title: 'Antigravity 原生会话', summary: '通过官方 ACP 对话，发送附件并查看文件结果。', origin: '来自 Antigravity', detail: '登录由官方 agy 管理。支持文字对话、停止回复和按对话选择官方模型，并同步右侧当前模型。官方返回思考片段时显示思考状态，详情默认折叠、展开后解析。原生 ACP 协商通过后，承接官方工具状态和原生审批选项；沿用官方权限规则、原生 MCP 与 Skills。直接沿用官方 CLI 的账号与原生资料，界面只选择工作目录。支持图片（以当前 ACP 协商为准）、文档与 ZIP 原文件引用，复用附件预览；成功文件修改与明确返回的工作目录内文件进入文件区。ZIP 不自动解压，实际解析由官方 CLI 决定。手动对应官方 Default，自动对应官方 Auto，Full 使用官方免审批；只读限制基本写改、命令与 MCP 调用，不是系统级隔离。支持按对话选择官方模型与思考强度、原生 Plan、官方会话列表与恢复，以及已授权的额外目录。中途消息暂存后可加入当前任务；审批或提问未答时等待处理，失败不自动重发。官方命令由用户从菜单选择并发送。原生提问显示表单，按官方选项值回传，支持回答、拒绝与停止；当前 CLI 的 MCP 表单路径仍未转发。分支与重新生成暂缓接入。' },
];

const reportedCapabilities = [
  ['streamingText', '文字流式回复', '逐步接收并展示现有线程的回复。'],
  ['cancellation', '停止回复', '把取消请求发给已连接的宿主。'],
  ['toolEvents', '工具状态', '接收宿主报告的工具事件。'],
  ['fileEvents', '文件状态', '接收宿主报告的文件事件。'],
  ['reconnect', '重新连接', '连接中断后可重新连接到原线程。'],
] as const;

export function partnerBuiltInCapabilities(source: CapabilitySource, partners: readonly Partner[]): BuiltInCapability[] {
  if (source === 'api_partner') return apiBuiltInCapabilities;
  if (source === 'local_cli') return localCapabilities;
  return partners.flatMap(partner => {
    if (partner.sourceMode !== 'existing_thread' || partner.isRemoved || partner.isPrototype
      || !partner.configured || partner.connectionStatus !== 'connected' || !partner.capabilities) return [];
    // RikkaHub and Operit return thread data; their stored flags are setup defaults.
    if (isExternalThreadProvider(partner.serviceType)) return [];
    const report = partner.capabilities;
    return reportedCapabilities.flatMap(([id, title, summary]) => report[id] ? [{
      id: `${partner.id}:${id}`,
      title,
      summary,
      origin: `来自 ${partner.publicIdentity.displayName}`,
      detail: '这项能力来自接回伙伴现有的连接记录。',
    }] : []);
  });
}
