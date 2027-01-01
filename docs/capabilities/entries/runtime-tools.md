---
{
  "name": "运行状态、项目与协作工具",
  "id": "asterium.runtime-tools",
  "appliesTo": [
    "api",
    "local_cli"
  ],
  "protocols": [
    "internal"
  ],
  "permissionBoundary": "按实际会话、工作区、群聊与授权提供工具；工具不存在时不得宣称可调用。",
  "status": "stable",
  "codeEntries": [
    "src/main/runtime/AsteriumRuntimeTools.ts",
    "src/main/creation/CreationAccess.ts",
    "src/main/creation/creationFrame.ts",
    "src/main/creation/frameRuntime.js",
    "src/main/ipc/creationIpc.ts",
    "src/renderer/components/chat/MarkdownContent.tsx",
    "src/shared/creation/markup.ts",
    "src/renderer/components/chat/creation/native/NativeLayout.tsx",
    "src/renderer/components/chat/creation/parser/layoutCache.ts",
    "src/renderer/components/chat/creation/runtime/replyState.ts",
    "src/renderer/components/chat/creation/runtime/useReplyLayout.ts",
    "src/renderer/components/chat/creation/runtime/framePool.ts",
    "src/renderer/pages/ChatPage.tsx",
    "src/renderer/styles/appearance-customization.css",
    "src/renderer/app/appearanceCustomization.ts",
    "src/renderer/components/settings/AppearanceCustomizationView.tsx",
    "src/renderer/components/chat/creation/WebCreation.tsx",
    "src/renderer/components/chat/creation/webCreation.css",
    "src/main/runtime/PartnerCreationInstructions.ts",
    "src/renderer/components/chat/creation/PartnerCreation.tsx",
    "src/renderer/app/creationProgress.ts",
    "src/main/notebook/PartnerProjectNotebookService.ts",
    "src/main/api/ApiAgentRuntime.ts",
    "src/renderer/components/chat/toolPresentation.ts",
    "src/renderer/components/chat/TurnTimeline.tsx",
    "src/shared/contracts/runtime.ts",
    "src/main/adapters/ClaudeCliTransport.ts",
    "src/main/adapters/ClaudeCodeAdapter.ts",
    "src/main/security/ConversationAttachmentStore.ts",
    "src/main/runtime/PartnerRuntimePort.ts",
    "src/main/studio/StudioAttachments.ts",
    "src/main/runtime/PartnerDelegation.ts",
    "src/main/runtime/DelegationAccess.ts",
    "src/main/runtime/DelegationConversationRuntime.ts",
    "src/main/runtime/DelegationResultDelivery.ts",
    "src/main/runtime/RunCoordinator.ts",
    "src/main/runtime/PartnerRuntimeFactory.ts",
    "src/main/conversation/ConversationLifecycleService.ts",
    "src/main/conversation/NativeHistoryVisibility.ts",
    "src/main/conversation/SingleChatHistoryStore.ts",
    "src/main/conversation/SingleChatMessageStore.ts",
    "src/main/ipc/attachmentIpc.ts",
    "src/main/ipc/nativeSessionIpc.ts",
    "src/main/adapters/CodexCliAdapter.ts",
    "src/shared/delegationAccess.ts",
    "src/main/runtime/ExistingPartnerReview.ts",
    "src/main/adapters/CyberBossBridgeClient.ts",
    "src/main/agentIpc.ts",
    "src/shared/existingPartnerReview.ts",
    "src/main/runtime/LocalRuntimeResolver.ts",
    "src/main/runtime/MessageRuntime.ts",
    "src/main/runtime/LegacyRunPath.ts",
    "src/main/runtime/RuntimeEventBridge.ts",
    "src/main/runtime/RuntimeRunHooks.ts",
    "src/main/runtime/RuntimeToolBindings.ts",
    "src/main/runtime/DelegationExecutor.ts",
    "src/main/runtime/DelegationToolHandler.ts",
    "src/main/runtime/ExistingPartnerAttachmentDelegation.ts",
    "src/main/runtime/DelegationDocuments.ts",
    "src/main/runtime/DelegationDocumentHost.ts",
    "src/renderer/delegationExtraction.ts",
    "src/shared/delegationDocuments.ts",
    "src/main/runtime/SessionMaintenanceRuntime.ts",
    "src/main/runtime/ExistingThreadService.ts",
    "src/main/studio/StudioTurnRuntime.ts",
    "src/shared/mail.ts",
    "src/main/mail/MailAccessService.ts",
    "src/main/mail/MailImapClient.ts",
    "src/main/mail/MailParserWorker.ts",
    "src/main/mail/mailParseWorker.ts",
    "src/main/conversation/ConversationWorkspaceService.ts"
  ],
  "tests": [
    "tests/unit/asteriumRuntimeTools.test.ts",
    "tests/unit/partnerProjectNotebookService.test.ts",
    "tests/unit/apiAgentRuntime.test.ts",
    "tests/api-providers-acceptance.mjs",
    "tests/renderer/TurnTimelinePresentation.test.tsx",
    "tests/renderer/HybridLayout.test.tsx",
    "tests/long-chat-browser.mjs",
    "tests/unit/appearanceCustomization.test.ts",
    "tests/studio-browser-smoke.mjs",
    "tests/renderer/PartnerCreation.test.tsx",
    "tests/creation-web-electron.mjs",
    "tests/unit/creationAccess.test.ts",
    "tests/unit/creationIpc.test.ts",
    "tests/partner-creations-browser.mjs",
    "tests/renderer/AutomationsView.test.tsx",
    "tests/unit/agentProtocol.test.ts",
    "tests/unit/claudeCliBootstrap.test.ts",
    "tests/unit/nativeProfileReload.test.ts",
    "tests/unit/nativeProfileRecovery.test.ts",
    "tests/unit/nativeSessionCompaction.test.ts",
    "tests/claude-cli-acceptance.mjs",
    "tests/unit/studioAttachments.test.ts",
    "tests/unit/partnerRuntimePort.test.ts",
    "tests/unit/existingPartnerReview.test.ts",
    "tests/unit/existingPartnerAttachmentDelegation.test.ts",
    "tests/unit/delegationDocuments.test.ts",
    "tests/delegation-documents-electron.mjs",
    "tests/renderer/DelegationOriginalAttachments.test.tsx",
    "tests/unit/delegationAccess.test.ts",
    "tests/unit/partnerDelegation.test.ts",
    "tests/unit/delegationResultDelivery.test.ts",
    "tests/unit/delegationIpc.test.ts",
    "tests/unit/nativeHistoryVisibility.test.ts",
    "tests/unit/nativeSessionIpc.test.ts",
    "tests/unit/codexCliAdapter.test.ts",
    "tests/unit/localRuntimeDetectionIpc.test.ts",
    "tests/unit/partnerRuntimeFactory.test.ts",
    "tests/unit/runCoordinator.test.ts",
    "tests/unit/runInteractionIpc.test.ts",
    "tests/unit/attachmentIpc.test.ts",
    "tests/unit/conversationLifecycleService.test.ts",
    "tests/unit/singleChatHistoryStore.test.ts",
    "tests/unit/singleChatMessageStore.test.ts",
    "tests/renderer/Phase6RunHistoryIntegration.test.tsx",
    "tests/renderer/ExistingPartnerReview.test.tsx",
    "tests/unit/localRuntimeResolver.test.ts",
    "tests/unit/mail.test.ts",
    "tests/unit/mailTransport.test.ts",
    "tests/mail-worker-smoke.mjs",
    "tests/unit/conversationWorkspaceService.test.ts"
  ],
  "docs": [
    "docs/capabilities/schema.md",
    "docs/release-status.md",
    "docs/claude-cli-compatibility.md",
    "docs/studio-attachments.md",
    "docs/existing-partner-review-v1.md",
    "docs/delegation-access.md",
    "docs/delegation-result-delivery.md",
    "docs/delegation-integration-verification-20261124.md",
    "docs/agent-ipc-final-service-extraction.md",
    "docs/agent-ipc-final-service-granularity.md",
    "docs/agent-ipc-final-service-verification-20261124.md",
    "docs/releases/1.4.0-beta.2.md",
    "docs/partner-creations.md",
    "docs/appearance-customization.md",
    "docs/mail-connections.md",
    "docs/mail-implementation.md",
    "docs/conversation-workspace-and-memory-details.md",
    "docs/releases/1.2.0-beta.1.md"
  ],
  "lastVerifiedCommit": "4d13f535c1246bffe814640e3d9edd24fdebfb5b"
}
---

运行状态、项目与协作工具的当前代码入口、测试和权限边界见以上元数据。

Claude 运行通道改为官方 CLI 与 stdio MCP；复用既有记忆、笔记、任务与协作工具，不另建业务服务。资料重读、恢复及压缩保留原服务与合成测试；官方 CLI 的主审批、取消、断连等有单独 Windows 本地合成验证，完整真实协作仍待验收。

此前关于页阶段核验绑定已存在代码提交 `2b084045c0f923bba54127d0cb3366a730df55f5`，不继承旧候选验收归属。构建和人工验收分别以新候选独立报告为准；模拟、源码及配置核验不代表真实服务或普通账户验收通过。

官方 CLI 合成回归还覆盖明确 session ID 恢复及部分流事件；不等于真实订阅已验收。

Full 原生命令使用经用户授权的当前 Windows 账户权限；路径检查和受管资料服务不构成任意命令的操作系统级隔离。主审批、只读及取消约束继续生效。

CLI 子进程单独关闭后台自更新，不更改用户全局设置，仍由用户维护官方版本；真实订阅验收独立记录。


## 首版补齐阶段

本轮将群聊用户附件交给既有本地/API 运行通道，conversation_files 的附件列表按 Main 当前绑定的群聊及输入边界提供。单轮原生/多模态输入最多附带上下文中最近 10 个唯一附件，公开历史与查询仍保留附件引用。工具、审批与会话格式继续沿用，不增加模型权限；具体文件理解与真实协作待新候选验收。

首版补齐阶段曾绑定代码提交 `a4a5ace1446b0a2601099cae337c21fbb56a8fb8`，此前来源 `2b084045c0f923bba54127d0cb3366a730df55f5` 保留在历史中。全套检查及新包验收结果另见独立候选报告。

## 伙伴创作（单聊试用）

桌面单聊及其重答声明可显示卡片。主进程 `src/main/runtime/PartnerCreationInstructions.ts` 按会话范围提供可选排版说明，伙伴可按语境自行选择，`/创作` 可明确请求。API 和 Claude Code 使用系统上下文，Codex 在启动或续聊时提供，文本宿主在合适的消息中附加说明。群聊、工作室和其他渠道不主动附加。`MarkdownContent` 只在单聊伙伴正文中激活创作内容。`asterium` 保留旧 JSON 卡片，兼容顶层分栏。`asterium-html` 在 `src/renderer/components/chat/creation/WebCreation.tsx` 按可见性加载独立的沙箱页面，支持内联 HTML、CSS、JavaScript、SVG 和 Canvas。`src/renderer/app/creationProgress.ts` 使用 IndexedDB，按对话、消息、正文段、位置与内容区分存档，点击不回传模型。详见[伙伴创作](../../partner-creations.md)。

开发分支 `1.4.0-beta.3` 新增行内 `ui:` 和 `asterium-ui`。`src/shared/creation/markup.ts` 限制语法与规模，`src/renderer/components/chat/creation/native/NativeLayout.tsx` 绘制局部内容，同条回复的变量可联动并在本地保存。点击复制只写入按钮展示的值。读取图片沿用工作区授权。`creation/runtime/framePool.ts` 限制活跃网页数量。使用合成数据验证交互、重载恢复与长对话切换。

从 1.4.0-beta.4 起，单聊和群聊的简洁模式保留自己的气泡和外观覆盖。伙伴正文使用透明背景，伙伴绘制的装饰仍按内容渲染。外观设置预览与对话共用样式，切换模式不改变历史内容或工具权限。已用合成数据核验单聊、群聊与设置预览。在 Electron 中核验夜间启动和深浅色切换时互动网页两侧透明、作品底色和互动进度保留，代码绑定见上方 lastVerifiedCommit。

`src/main/creation/creationFrame.ts` 只提供固定页面，通过独立消息端口传递内容。卡片不直接获得桌面桥。点击请求经 `src/main/ipc/creationIpc.ts` 和 `src/main/creation/CreationAccess.ts` 校验来源、伙伴、当前单聊、工作区和权限，每次显示真实目标并要求确认，重查绑定。允许受限公开 HTTPS 文本读取、工作区目录与文本和图片读取、有限文本写入。只读和计划模式禁止写入。

本轮在合成会话中核验了自主排版说明、卡片交互与进度隔离。真实模型是否主动使用卡片、外部宿主的转发效果和安装体验仍待实际验收。

## 聊天操作记录

每条回复里的可见思考摘要集中在一个默认收起的入口，展开后按出现顺序阅读。摘要穿插在命令之间时，连续命令仍从两条起折叠。连续成功的操作从两条起按类型计数折叠。Codex 原生历史保留可识别的工具名，按调用标识补齐缺失的类别，不猜测未知工具。仍在执行的混合操作沿用四条以上或三条同类时折叠的规则，执行中的数量显示在标题上。操作失败、思考中断、授权、追问、独立文件交付和委派回执各自显示。收起后不渲染摘要正文和操作明细，原始时间线保留在聊天记录中。

本次核验范围为聊天时间线展示。组件测试和浏览器合成验收覆盖摘要与命令的展开、收起、失败提示和审批操作。600 条合成历史消息下检查了持续更新时的草稿和滚动位置。未调用真实模型，未验收安装包。此前运行工具核验基线为 `7f12c8f4d28fea6e9c5e0454c38ac32a9285527b`。

## 伙伴委派

2026-11-23 独立工作树增量：发起伙伴选择 read/write；接回伙伴继续使用原 v1 接口，仅在 message 中追加“本次只读”或“本次可按授权执行”的要求，不新增 HTTP 权限字段或接收端升级要求。read 依赖模型遵守提示词，不代表服务器强制沙箱隔离；实际执行和审批仍沿用接收端原有配置。星丛保留只读／Plan 不可发起 write、排队前复查及未知回执只查原 ID 的处理。普通本地/API 一次性委派仍只读，旧原生线程工具清单不自动升级。此前未发布的 v2 草案已撤回。设计与分阶段验证见[委派任务说明](../../delegation-access.md)。提示词方案历史代码为 `6889c9e1849e1fb65f0c1fe7f534184f9b070bc5`；当前整合绑定见上方 lastVerifiedCommit，不代表已发布。

单聊委派工具、持久队列、结果与取消入口见 [阶段核验](../../partner-delegation-implementation.md)。本地 Codex 可作为执行伙伴接收文本和指定图片。该入口使用宿主读取权限，任务目录外的强制拒读仍待验收。

接回伙伴的 Markdown 复核使用现有 v1 接口，发送一份 Markdown 文件和简短说明，回执回到发起单聊任务卡。详见 [接回伙伴复核契约](../../existing-partner-review-v1.md)。

普通附件转交复用接收方已开放的普通文件 v1 能力和原线程。单份 Markdown 继续使用专用复核，其他格式或多件附件使用普通消息提交原始字节和任务说明。本次只接受用户在本轮选定且绑定到原消息的附件快照，派单与提交前复查格式、限额及线程。回复按原消息 ID 匹配，无消息 ID 时要求原提交回显和本次唯一回执标记。确认后回到发起任务卡。已提交却无法确认的任务保留待确认，普通附件通道没有专用复核的查询接口，重启后不重复提交。普通消息可见性由接收方部署决定。已在明确授权的隔离连接用合成 ZIP 核对原件可读及回执回到发起任务卡。

文档提取为本机 Codex、Claude 和 API 委派共用。Main 只读取本轮明确选中、绑定原消息的附件快照并复核哈希。TXT、MD、CSV、JSON 读取 UTF-8 正文，PDF、DOCX、XLSX、PPTX 在无 Preload 和 Node 的独立沙箱窗口内解析，解析每件最多 20 秒。PDF 保留原页码，XLSX 保留工作表顺序、名称和单元格范围，PPTX 按演示顺序保留正文。Word 正文、PDF 文字层、单元格显示值及幻灯片正文是提取范围。扫描 OCR、公式执行、ZIP 作为文档解包与原版式交付不在此范围内。

每件纯文本上限 160,000 字节，其余使用 20 MiB 附件快照上限。任务说明及提取文字合计最多 40,000 字符。PDF 最多解析前 100 页，PPTX 最多解析前 100 张幻灯片。表格最多解析前 24 个工作表，每表前 500 行及使用范围起点后的 128 列。超出结构上限或部分页面无文本时，发送给伙伴的材料标记为部分提取。新文档提取失败、没有正文或超限时，使用现有任务卡的失败状态和原因字段，该项任务不会提交给接收伙伴。合成文档和隔离 Electron 的核验绑定见上方 lastVerifiedCommit。

Markdown 复核阶段的代码提交为 `a8c1a7838c732fa834d23cc463dff39d393f44cb`。该阶段仓库内验证覆盖模拟宿主的文件上传、同 ID 恢复查询、忙碌重试和界面回卡，实际连接与验收原件在私有环境留存；本轮结构化 SHA 与验证范围见上方源码增量和委派任务权限记录。

单聊任务卡跟在发起委派的伙伴气泡中对应的「派出小弟」记录之后。任务详情默认折叠。无法确定对应记录时，卡片在原轮气泡顶部显示。后台返回的结果仍更新原轮的卡片。

2026-11-24 整合第八阶段模块边界后，Main 持久记录原会话投递目标，在原单聊空闲时续用原线程主动汇报。同一单聊和发起伙伴可跨轮读取结果；前台消费正常完成后不重复后台汇报。用户消息优先，后台运行只尝试获取现有写租约，并在租约内复查绑定、重绑本轮工具；排队用户不会提前替换正在汇报的配置。

内部输入按 Main 的确切消息／运行身份隐藏于 Codex 原生历史分页、搜索和定位，保留伙伴回复、工具及真实用户输入。重启仅补送尚未开始的结果；已接受或无法确定的提交不会盲目重发。read/write 仍为原 v1 message 的任务提示，不要求服务器升级。数据流、限制和合成验收边界见[原会话回传说明](../../delegation-result-delivery.md)。此前委派整合阶段的核验绑定已存在代码基线 `d03e3bfaf89eab4ffcbc268d4c69d11ed2168361`，在后续纯文档提交记录[核验](../../delegation-integration-verification-20261124.md)，不沿用旧候选验收归属。

最终业务辅助逻辑收尾的源码与合成回归核验绑定 `4ed57df4cab29444a48ad9f8b128e1dbc0ad5045`。模块归属与颗粒度审查见新增文档；既有工具、权限、协议和界面行为保持不变。该核验不扩展真实服务验收范围。


## 邮箱接入源码增量（2026-12-14，本地已提交，未发布）

当前邮箱任务分支新增 QQ／163 只读查询、单聊伙伴授权和托管邮件提醒。Codex 仅在新线程注册新增查询工具，旧线程可通过程序预取接收提醒；Claude Code 与直连伙伴沿用现有注册路径。Antigravity、接回伙伴、群聊和工作室不开放邮箱工具。每个邮箱独立设置提醒，一位伙伴负责定时提醒，其他获授权伙伴仍可按需查信；选择接收对话和时间后保存即生效，页面告知相应模型额度。未授权伙伴时不查信或提醒，不改变原生登录、线程与权限规则。本轮新增能力已核验并绑定已存在的代码提交 `710d4d0cd01a949a29d9aa51e0aec39399f85f54`；真实邮箱、伙伴主动提醒和安装包仍分别待验收，不沿用此前候选的结论。模块、合成验证与待真实验收项见 [邮箱实施记录](../../mail-implementation.md) 和 [邮箱使用说明](../../mail-connections.md)。

## 2026-12-18 对话目录与记忆详情

asterium_status(key=workspace) 和 asterium_workspace(action=list) 返回当前单聊的 CWD 及当前权限模式，额外目录仍由伙伴共享。未新增工具名或重注册旧线程工具；工作室及群聊的项目目录规则保持原样。未变更历史及 100 次焦点检查不写盘的回归保留。

本轮绑定上方已存在且完成自动检查的代码提交。341 个测试文件、2416 项测试通过，保留既有 2 项待办；独立 Electron 的 Main／Preload／界面及重启恢复通过，深浅主题与三种窗口尺寸使用合成资料验证。真实原生账号、模型与安装包未在本轮验收；未打包、未推送、未发布。范围见[本轮说明](../../conversation-workspace-and-memory-details.md)。
