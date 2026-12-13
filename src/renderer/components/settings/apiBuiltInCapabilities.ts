import type { BuiltInCapability } from './partnerBuiltInCapabilities';

const workspace = '需要已授权的工作区。实际操作遵循本轮权限与审批。';
const delegation = '适用于开放伙伴委派的会话。只在你明确要求委派后调用。';

const apiTools = [
  { id: 'asterium_list_rooms', title: '群聊目录', summary: '查看自己已加入的群聊、成员和发言规则。', detail: '只查询公开群聊，不开放私聊，不会把读取标成处理完成。' },
  { id: 'asterium_read_history', title: '群聊历史', summary: '分页查看已授权群聊的公开内容，支持超长消息分块。', detail: '只查询公开群聊，不开放私聊，不会把读取标成处理完成。' },
  { id: 'deliver_file', title: '文件交付', summary: '把已有文件登记为本轮交付，显示在对话中。', detail: '需要已授权的工作区或本轮允许读取的文件。' },
  {
    id: 'delegate_tasks', title: '伙伴委派', summary: '把任务交给另一位已接入的伙伴，收回结果。',
    toolNames: ['list_delegate_partners', 'delegate_tasks', 'wait_delegate_tasks'],
    detail: delegation,
  },
  { id: 'web_search', title: '联网搜索', summary: '搜索公开网页，返回标题、摘要和链接。', detail: '使用网络配置显示的搜索顺序。' },
  { id: 'web_fetch', title: '网页正文', summary: '读取公开 HTTPS 网页的正文。', detail: '适用于可直接访问的网页和支持的文本格式。' },
  { id: 'read_attachment_text', title: '读取附件文字', summary: '分段读取本轮附件提取出的正文。', detail: '有可供读取的对话附件时提供。' },
  {
    id: 'workspace-files', title: '工作区文件', summary: '列目录、查找文件，并读取、写入或编辑文本。',
    toolNames: ['list_directory', 'search_files', 'read_file', 'write_file', 'edit_file', 'delete_path'],
    detail: workspace,
  },
  { id: 'run_command', title: 'PowerShell 命令', summary: '在当前工作环境执行 PowerShell 命令。', detail: workspace },
  { id: 'asterium_status', title: '会话状态', summary: '查询星丛会话和运行状态。', detail: '由星丛的会话工具提供。' },
  { id: 'asterium_workspace', title: '工作区管理', summary: '查看当前工作区，并请求可用的工作区操作。', detail: '具体操作取决于会话支持的工作区能力。' },
  { id: 'mention_partner', title: '邀请群聊伙伴', summary: '在群聊中邀请另一位伙伴继续讨论。', detail: '支持伙伴邀请的群聊会话才提供。' },
  { id: 'asterium_task', title: '任务交接', summary: '查看任务约定，提交结构化交接结果。', detail: '由当前工作室任务提供。' },
  { id: 'submit_workflow_draft', title: '工作流草稿', summary: '提交结构化的工作流草稿。', detail: '由工作流规划会话提供。' },
  {
    id: 'memory-read', title: '记忆检索', summary: '查找自己的星丛记忆，并展开原始对话出处。',
    toolNames: ['search_memory', 'read_memory_source'], detail: '伙伴在此会话中有读取星丛记忆的权限时提供。',
  },
  {
    id: 'memory-write', title: '记忆维护', summary: '保存新记忆、添加评注，或更新已有记忆。',
    toolNames: ['hold_memory', 'comment_memory', 'update_memory'], detail: '伙伴在此会话中有写入星丛记忆的权限时提供。',
  },
  { id: 'project_notebook', title: '项目工作笔记', summary: '按项目读取和维护自己的工作笔记。', detail: '由支持项目笔记的会话提供，写入遵循当前权限。' },
  { id: 'asterium_automation', title: '伙伴自动化', summary: '按会话权限管理自己的自动化任务。', detail: '当会话提供自动化管理工具时可用。' },
  { id: 'request_user_input', title: '向用户确认', summary: '等待用户回答规划中需要确认的问题。', detail: '在 Plan 模式下提供。' },
  {
    id: 'mcp-management', title: 'MCP 登记', summary: '查看自己已绑定的 MCP，并登记你要求添加的服务。',
    toolNames: ['asterium_mcp_list', 'asterium_mcp_install'], detail: '登记后可以在 MCP 配置里查看。认证凭据由用户在配置页填写。',
  },
].map(card => ({
  origin: '星丛内置',
  ...card,
  toolNames: card.toolNames ?? [card.id],
}));

export const apiBuiltInCapabilities: BuiltInCapability[] = [
  ...apiTools,
  { id: 'api-text-stream', title: '流式文字回复', summary: '模型返回文字时逐段显示。', origin: 'API 会话', detail: '模型返回的文字流由星丛逐段呈现在对话中。' },
  { id: 'api-image-input', title: '聊天图片输入', summary: '把图片随聊天消息发给站点。', origin: 'API 会话', detail: '开启伙伴的图片输入后，星丛按当前协议传送图片，由站点处理。' },
];
