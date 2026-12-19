---
{
  "name": "伙伴接入",
  "id": "asterium.partners",
  "appliesTo": [
    "local_cli",
    "api",
    "existing_thread"
  ],
  "protocols": [
    "codex-cli",
    "claude-cli",
    "deepseek-chat",
    "cyberboss-bridge"
  ],
  "permissionBoundary": "原生宿主权限与星丛审批并行生效；手动命令等待允许，Full 授权当前 Windows 账户权限，不提供任意原生命令的操作系统级文件隔离。只读、取消、会话归属和一次性审批仍校验。现有线程须明确绑定。",
  "status": "experimental",
  "codeEntries": [
    "src/main/adapters/CodexCliAdapter.ts",
    "src/renderer/components/ui/CodexQuotaDetail.tsx",
    "src/renderer/app/nativeCodexHistory.ts",
    "src/shared/codexHistory.ts",
    "src/main/adapters/ClaudeCodeAdapter.ts",
    "src/main/adapters/ExistingThreadAdapter.ts",
    "src/main/adapters/CyberBossBridgeClient.ts",
    "src/main/api/ApiProviderRegistry.ts",
    "src/main/adapters/ClaudeCliTransport.ts",
    "src/main/adapters/claudeStdioProxy.cjs",
    "native/claude-bridge/ClaudePipeHost.cs",
    "src/main/partner/PartnerProfileService.ts",
    "src/main/runtime/LocalRuntimeResolver.ts",
    "src/main/runtime/SessionMaintenanceRuntime.ts",
    "src/main/runtime/ExistingThreadService.ts",
    "src/main/diary/DiaryGenerators.ts",
    "src/main/adapters/AntigravityAdapter.ts",
    "src/main/adapters/AntigravityTurnStream.ts",
    "src/main/adapters/AntigravityAcpClient.ts",
    "src/main/adapters/AntigravityPermissions.ts",
    "src/main/adapters/AntigravityNativeEvents.ts",
    "src/main/adapters/AntigravityPermissionPolicy.ts",
    "src/main/adapters/AntigravityAttachments.ts",
    "src/main/adapters/AntigravityFileResults.ts",
    "src/main/adapters/AntigravityPromptTurn.ts",
    "src/main/adapters/AntigravitySessionConfig.ts",
    "src/main/adapters/AntigravitySessionState.ts",
    "src/main/adapters/AntigravityUserInput.ts",
    "src/main/runtime/AntigravityModelService.ts",
    "src/main/runtime/AntigravitySessionService.ts",
    "src/renderer/components/settings/AntigravitySessionPicker.tsx",
    "src/renderer/components/ui/AntigravityModelPicker.tsx",
    "src/main/conversation/ConversationWorkspaceService.ts",
    "src/main/ipc/conversationWorkspaceIpc.ts",
    "src/main/runtime/MessageRuntime.ts",
    "src/renderer/components/ui/ConversationWorkspacePicker.tsx",
    "src/main/conversation/CodexThreadLifecycleService.ts",
    "src/main/adapters/codexSessionFile.ts",
    "src/main/conversation/NativeSessionImportService.ts",
    "src/main/ipc/nativeConversationImportIpc.ts",
    "src/shared/nativeSessionImport.ts",
    "src/main/conversation/CodexRegenerationService.ts",
    "src/main/adapters/CodexRegenerationNative.ts",
    "src/renderer/app/importedCodexRegeneration.ts",
    "src/main/conversation/ClaudeRegenerationService.ts",
    "src/main/adapters/ClaudeRegenerationNative.ts",
    "src/renderer/app/claudeRegeneration.ts",
    "src/renderer/app/feedbackPresentation.ts",
    "src/renderer/app/useFeedbackState.ts",
    "src/renderer/styles/feedback.css",
    "src/renderer/components/chat/runtimeOperationLabel.ts",
    "src/renderer/components/chat/toolPresentation.ts"
  ],
  "tests": [
    "tests/unit/codexCliAdapter.test.ts",
    "tests/renderer/PartnerQuickCard.test.tsx",
    "tests/unit/codexThreadImport.test.ts",
    "tests/codex-import-browser.mjs",
    "tests/unit/nativeCodexHistory.test.ts",
    "tests/renderer/SingleChatHistoryCutover.test.tsx",
    "tests/unit/apiAgentRuntime.test.ts",
    "tests/long-chat-browser.mjs",
    "tests/unit/claudeCodeAdapter.test.ts",
    "tests/unit/existingThreadAdapter.test.ts",
    "tests/unit/existingThreadRecovery.test.ts",
    "tests/renderer/AgentChatFlows.test.tsx",
    "tests/unit/apiProviderRegistry.test.ts",
    "tests/unit/claudeCliBootstrap.test.ts",
    "tests/unit/claudePlanRevision.test.ts",
    "tests/claude-cli-acceptance.mjs",
    "tests/unit/localRuntimeResolver.test.ts",
    "tests/unit/runInteractionIpc.test.ts",
    "tests/unit/antigravityAdapter.test.ts",
    "tests/unit/antigravityAttachments.test.ts",
    "tests/unit/antigravityFileResults.test.ts",
    "tests/unit/antigravityTurnStream.test.ts",
    "tests/unit/antigravityIpc.test.ts",
    "tests/renderer/AntigravityModelPicker.test.tsx",
    "tests/antigravity-runtime-acceptance.mjs",
    "tests/unit/antigravityAcpClient.test.ts",
    "tests/unit/antigravityPermissions.test.ts",
    "tests/unit/antigravityNativeEvents.test.ts",
    "tests/antigravity-native-acceptance.mjs",
    "tests/antigravity-native-electron.mjs",
    "tests/antigravity-load-browser.mjs",
    "tests/unit/antigravityPromptTurn.test.ts",
    "tests/unit/antigravitySessionInteractions.test.ts",
    "tests/renderer/AntigravityGuidanceOrder.test.tsx",
    "tests/renderer/AntigravityInteractions.test.tsx",
    "tests/unit/conversationWorkspaceService.test.ts",
    "tests/unit/conversationWorkspaceIpc.test.ts",
    "tests/unit/conversationWorkspaceHost.test.ts",
    "tests/renderer/WorkspaceSwitchFlow.test.tsx",
    "tests/conversation-workspace-desktop-smoke.mjs",
    "tests/unit/codexThreadLifecycleService.test.ts",
    "tests/unit/nativeSessionIpc.test.ts",
    "tests/unit/nativeConversationImport.test.ts",
    "tests/native-import-browser.mjs",
    "tests/unit/codexRegenerationService.test.ts",
    "tests/unit/codexRegenerationNative.test.ts",
    "tests/renderer/ImportedCodexRegeneration.test.tsx",
    "tests/codex-regeneration-native.mjs",
    "tests/codex-regeneration-browser.mjs",
    "tests/unit/claudeRegenerationService.test.ts",
    "tests/unit/claudeRegenerationNative.test.ts",
    "tests/renderer/ClaudeChatFlow.test.tsx",
    "tests/claude-regeneration-native.mjs",
    "tests/claude-regeneration-browser.mjs",
    "tests/renderer/FeedbackPresentation.test.tsx",
    "tests/renderer/RuntimeOperationWording.test.tsx"
  ],
  "docs": [
    "docs/capabilities/schema.md",
    "docs/single-chat-storage-stage-1.md",
    "docs/single-chat-storage-stage-4.md",
    "docs/claude-cli-compatibility.md",
    "docs/claude-cli-release-blocker.md",
    "docs/agent-ipc-final-service-extraction.md",
    "docs/agent-ipc-final-service-granularity.md",
    "docs/agent-ipc-final-service-verification-20261124.md",
    "docs/antigravity-model-selection.md",
    "docs/antigravity-runtime.md",
    "docs/antigravity-session-interactions.md",
    "docs/antigravity-acceptance.md",
    "docs/conversation-workspace-and-memory-details.md",
    "docs/releases/1.2.0-beta.1.md",
    "docs/releases/1.2.0-beta.3.md",
    "docs/claude-native-regeneration.md",
    "docs/releases/1.2.0-beta.4.md",
    "docs/ui-guidelines.md"
  ],
  "lastVerifiedCommit": "0f80d04e8a5081584259900ac50253ab73b0e5e5"
}
---

当前核验基线为 `b06b87164559f13a19ccfcdad01dd5f35768291c`（v1.2.0-beta.4）。本轮导入、CWD、原生重答、Runtime 与提示颜色代码已提交并检查；下文早期“未提交”及旧测试统计保留阶段来源，不表示当前仍未提交。源码检查、打包应用、安装器与用户安装验收各自记录，当前发布版本为 v1.2.0-beta.4，实际远端状态以发行页为准。

伙伴接入的当前代码入口、测试和权限边界见以上元数据。

单聊右侧伙伴卡在展开后查询本机 Codex 伙伴所用的 ChatGPT 套餐额度。卡片按服务返回的周期展示剩余百分比和重置时间，七天周期显示为「每周额度」，也可手动刷新。主进程通过伙伴绑定的本机运行时调用 Codex App Server 的账户查询接口，凭据由 Codex 管理。查询无需原生线程或聊天消息。额度查询和显示通过合成回归验证。

Claude 改为未修改官方 CLI，MCP 使用 stdio，经账户和当前 CLI 进程树绑定的本机 IPC 调用主进程业务与审批。原生工具显式 ask，路径检查与卡片归属为主，Hooks 仅为额外防线；无 SDK 回退或产品 HTTP 桥接。真实订阅仍待验收，版本支持以 Windows 合成服务实测报告为准，不推断更高版本。

上述 Claude 核验绑定已存在代码提交 `2b084045c0f923bba54127d0cb3366a730df55f5`，不继承旧候选验收归属。构建和人工验收分别以新候选独立报告为准；模拟、源码及配置核验不代表真实服务或普通账户验收通过。

官方 CLI 合成回归还覆盖明确 session ID 恢复及部分流事件；不等于真实订阅已验收。

维护者已明确 Full 的原生账户权限。前次编码路径观察及失败报告作为历史保留，当前验收按手动允许／拒绝、Full 放行、只读拒绝及桥接归属执行；不新增 Claude 沙箱。

CLI 子进程单独关闭后台自更新，不更改用户全局设置，仍由用户维护官方版本；真实订阅验收独立记录。

## 单聊与群聊的一次性上下文交接（当前工作区）

用户可将近期勾选的文本原话带到同一伙伴的单聊或群聊。主进程按来源消息 ID 核对并读取原文，只随目标伙伴下一轮发送。交接卡只保存在内存，群聊按实际发言队列将其交给选定的 API 或本地 CLI 伙伴。接收运行确认接手后清除草稿。交接正文不进入群聊公共消息或星丛长期记忆，原生线程可能保留已接收的输入。外部线程暂未接入。当前工作区入口为 `src/main/runtime/ContextHandoffService.ts`，模拟验收覆盖来源筛选、群聊私有分发、API 历史排除与原话选择。

## CyberBoss 单聊后续回复（当前工作区）

接回伙伴的单聊线程监听支持宿主延迟上线和断线恢复。连接成功及收到线程变化通知时，以宿主当前会话核对绑定，避免旧通知覆盖当前线程。普通消息和窗口焦点变化不会触发额外的线程查询。

脱敏回放中，用户事件带有 `clientMessageId`，工具前后的两条回复均缺少轮次 ID，之后也没有终态。

星丛在首条回复到达后释放本地发送状态，并继续消费同一 SSE 游标。后续文本回复在原单聊独立显示，按 SSE ID 去重。带有相同 `clientMessageId` 的原提问回显会保留当前回复路由。收到其他用户消息、无法关联的用户回显或线程切换时，会结束旧回复路由。无需修改 CyberBoss SSE 协议。桥接重连和界面追加已通过合成回归，真实外部伙伴仍待开发版联调。

## CyberBoss 单聊发送图片和普通文件

已连接的接回伙伴支持 JPG、PNG、WebP 和 GIF，单张至多 10 MiB，一次最多 4 张。报告普通文件 v1 能力的宿主还支持 MD、TXT、CSV、JSON、PDF、DOCX、XLSX、PPTX 和 ZIP，单件至多 20 MiB。每条消息附件合计最多 10 件、50 MiB，其中图片仍最多 4 张。实际可选类型和限额受宿主能力约束。旧宿主仍可发送图片和文字。

超过 20 MiB 的普通磁盘文件作为「本地引用」随单聊文本传递原路径。接回伙伴用已有的文件访问方式打开该位置，文件内容留在原处。

主进程读取本轮已提交的对话快照，经现有会话鉴权分别上传图片和普通文件原始字节。含普通文件的消息将附件引用、正文、绑定线程 ID 和消息幂等 ID 一起原子提交。允许无正文或图文文件混发。上传失败时停止提交。传输结果不明时，客户端最多使用同一份请求重试一次。已发送的附件可以从本地快照预览或另存。当前范围是星丛单聊发给伙伴。仓库核验使用合成宿主，覆盖纯图片、纯文件、混发、线程切换和幂等重试。


## 本机 Codex 原线程历史（当前工作区）

打开有原线程绑定的本机 Codex 单聊时，星丛可以只读加载原线程历史和更早页。主进程校验当前会话绑定、删除状态和工作区授权。原线程记录可补回旧星丛快照缺失的正文，续聊沿用原线程 ID。核验范围为合成会话和本机 App Server 的模拟模型回复。迁移模块、桌面接入范围和验收边界见 [第一阶段记录](../../single-chat-storage-stage-1.md)。

## RikkaHub 原对话（开发中）

在「伙伴管理 → 接回现有伙伴」选择 RikkaHub，输入手机 Web 服务地址和访问密码，读取当前助手下的旧对话并选择一条。星丛绑定所选会话 ID，显示手机所选消息分支的文字。回到星丛窗口、打开对话或发完消息时重新同步。原对话正生成时请先等待。首次范围为单聊文字。

已在隔离 Android 模拟器的 RikkaHub 3.3.4 和星丛开发版之间验证同一条旧对话的双向文字续聊。回复由本地合成模型接口生成。两端均显示新消息，星丛未出现重复记录。

## Operit 原对话（开发中）

在「伙伴管理 → 接回现有伙伴」选择 Operit，填入安卓端外部 HTTP 服务的 Web Chat 地址和访问令牌，选择一条旧对话。星丛使用 Operit 的会话列表、分页历史和按会话发送接口，保留原会话 ID。此接入覆盖单聊文字，切回星丛窗口或打开对话时刷新手机端新增的消息。

已在隔离 Android 模拟器的 Operit 1.12.2 和星丛开发版之间验证同一条旧对话的双向文字续聊。回复由本地合成模型接口生成，两端均显示新消息，每条新发送的消息只保留一份。

## 从 Windows 文件选择器导入 Codex 原线程



在 Codex 伙伴设置中点击「导入已有线程」，从所选运行时的 `sessions` 目录选择年、月或日文件夹，再点「读取线程」。再次打开选择器时，从上次所选文件夹的上一级开始。弹窗列出所选日期范围内可导入的线程，显示标题、最后更新时间和原工作目录。支持普通 `.jsonl` 和 Codex 压缩的 `.jsonl.zst`。星丛只读取文件头来核对线程 ID，续聊由 Codex 恢复原记录。同一线程只显示一次，续接 Codex 当前使用的记录，确认时再次核对。导入单聊使用自己的工作目录，普通单聊沿用伙伴的配置来源。重复导入会打开原窗口。

Codex 更新后，星丛会在原数据目录下重新匹配已登录的同类运行时。匹配结果用于导入。

目录不可访问时可以查看、搜索和翻页。点击「重新选择目录」为此单聊授权可访问的目录，继续使用同一条线程。普通单聊和其他伙伴保留原有目录与授权。

当前分支的导入实现入口是 `src/main/adapters/codexSessionFile.ts` 和 `src/shared/codexThreadImport.ts`。

Codex 桌面端占用写入时，可在释放原会话后使用消息旁的「重试」。导入的对话可继续发消息和引用，编辑并重新生成会涉及改变原生线程，因此导入的对话暂不提供该操作。已归档的线程须先在 Codex 恢复，再从 `sessions` 选择。

## 本机 Codex 单聊模型切换（当前工作区）

在单聊右侧伙伴卡的「选择模型」和「思考强度」中调整 Codex。模型列表由该伙伴已绑定的运行环境提供。选择按对话保存，从下一条消息起使用，并在同一个原生线程续聊。正在运行的轮次保留开始时的选择，计划修订和确认执行沿用这份选择。

## 本机 Codex 原线程搜索（第四阶段）

当前单聊搜索可查找只在已绑定 Codex 原线程中的消息，并定位到命中的历史页。搜索通过所选本机运行时只读分页，继续校验单聊绑定和工作区授权。原线程暂不可读或找不到匹配时，原有放大镜会查询星丛记录。核验来源为已存在的界面兼容修正提交，实施范围见 [实施与验证记录](../../single-chat-storage-stage-4.md)。

最终业务辅助逻辑收尾的源码与合成回归核验绑定 `4ed57df4cab29444a48ad9f8b128e1dbc0ad5045`。模块归属与颗粒度审查见新增文档；既有工具、权限、协议和界面行为保持不变。该核验不扩展真实服务验收范围。

## 伙伴资料包

桌面用户可在伙伴管理中导出人设、头像、星丛托管记忆及明确选中的已绑定 Skills。ZIP 同时包含可阅读的 Markdown 和用于星丛恢复的记忆备份。Main 在恢复前核对清单与文件限制，先预览，确认后建立待连接的伙伴。技能复制到当前资料环境并重建绑定，沿用当前设备的审批规则。原连接及权限由目标环境重新配置。相同资料包可回到此前恢复的伙伴。详见 [伙伴资料包](../../partner-bundles.md)。当前变更的验证基线待提交后绑定。

## Antigravity 本地文字伙伴

在「伙伴管理 → 邀请本地伙伴」选择 Google Antigravity（ACP），检测官方 CLI，或手动选择已安装的 `agy`。复制登录命令到系统终端，用个人 Google 账号在官方页面登录，再选择主工作目录并保存伙伴。登录由官方 CLI 管理。星丛只保存所选程序位置和对话绑定，账号与原生资料由官方 CLI 管理；用户选择主工作目录，聊天中的会话 ID 关联官方会话。

本地 CLI 的入口等宽排列在同一行。窗口较窄时，可以横向滚动查看后面的选项。

「公开身份资料」按等宽两列排列，头像预览及操作在下方。空间较窄时自动改为单列。「星丛资料代管」使用滑动开关控制各项设置。

Antigravity 检测会查询当前资料目录手选的程序、默认安装目录以及启动进程的 PATH。自定义目录可以用「选择 agy」保存到当前资料环境。检测只验证 CLI 版本和 ACP 指令，账号授权在官方 CLI 中完成。

当前支持新建单聊、连续发送文字和停止回复。原有发布基线中附件、工具调用和已有会话导入暂不开放；当前开发分支正在补原生工具与审批，见后文阶段记录。星丛启动未修改的官方 `agy acp`，通过标准输入输出收发消息，并关闭自动超额抵扣。额度取决于 Google 账号的 Antigravity 套餐。官方流程见 [Antigravity ACP 接入](https://antigravity.google/docs/cli/acp) 与 [额度规则](https://antigravity.google/docs/plans/)。

开发分支已用 Windows 的官方 Antigravity CLI 1.5.24 验证登录、建会话和 ACP 回传。合成验收覆盖文字回复和续接。首次真实文字请求触发 Google 的账号验证，之后在已通过官方验证的个人账号环境中，从星丛新建单聊并发送合成测试文字，收到 Gemini 的真实回复。付费会员额度未验证。

单聊模型选择放在右侧伙伴卡，按对话保存、下一轮生效。目录只显示官方 ACP 报告的模型；切换失败不会静默发送到其他模型。独立验收连接已验证目录读取、`session/set_model` 和原会话读回；本轮没有提交新的聊天 prompt。实现与边界见[Antigravity 模型选择](../../antigravity-model-selection.md)。安装包与会员计费按各自验收记录判断。

同一开发分支中，聊天列表、头像来源提示、伙伴卡及会话状态将 API 接入类型显示为「直连伙伴」，覆盖 API Key 和 ChatGPT OAuth；伙伴卡进一步展示具体连接方式。仅调整聊天呈现用语，新增伙伴入口、能力中心分类、内部类型及已有资料格式保持不变。

Antigravity Runtime 第一阶段现支持公开思考片段、思考结束／中断和当前模型观测。接入层合并高频片段；共用思考详情折叠时不解析，长详情按需由 Worker 解析。工具执行权限保持原边界。合成回归、独立官方文字与模型实测、长聊和展开性能结果及未验证范围见 [Runtime 记录](../../antigravity-runtime.md)。

本轮纯文档核验绑定已存在代码提交 `50a114b778aadaae4e1620d69f8664afc85ebdec`。OAuth、模型选择、公开 Runtime 及相关页面的专项测试、类型检查与隐私扫描已完成，具体真实连接与性能边界见对应文档。完整回归、安装包构建及安装验收分别以本轮候选收据和用户反馈为准。


开发中：Antigravity 原生 ACP 阶段 0–1 增加逐连接协商、原生审批选项与工具状态，并统一沿用官方 CLI 的账号与原生配置；界面只选择主工作目录，不提供隔离资料兼容选项。仅该连接确认协议与审批映射后解除其额外限制；元数据连接、未知请求和其他伙伴保留原策略。阶段 0–1 代码基线为 `6742dcf2c5cd40c3349f42a5e1fdbb83c6c2c42e`，已通过源码、独立窗口与用户验收；能力引用绑定该提交，不代表原生能力已全部接通。实施边界、真实测试与剩余项见 [原生 ACP 记录](../../antigravity-native-acp.md)。

Antigravity 阶段 2 开发中：单聊附件支持官方协商图片块及文档/ZIP 原文件引用；工作目录内成功文件差异和明确链接进入既有文件区。源码与独立界面验收通过，用户于 2026-12-06 确认文件交付正常；本轮代码核验绑定 `3db785c74404e8a23e7048d52255817937887fc5`。权限及大小边界、失败记录与真实结果见[附件与文件结果记录](../../antigravity-files.md)。

同一开发分支追加权限映射：手动对应官方 Default，自动对应当前会话提供的 Auto，Full 只对当前原生连接启用官方免审批参数，只读由该连接的基本拒绝配置及审批桥共同限制。Full/只读边界切换时重建连接并加载原线程；不改变 CC、Codex 的适配器与启动方式。源码与独立窗口验收通过，用户于 2026-12-06 确认本轮验收通过；本轮代码核验绑定 `3db785c74404e8a23e7048d52255817937887fc5`，只读边界与完整结果见[Antigravity 审批映射](../../antigravity-permissions.md)。

当前开发分支的阶段 3 增加官方模型/思考配置、Plan、命令菜单、会话列表/恢复/关闭、额外目录、原生提问表单和运行中插话。表单按官方标签显示并回传原始选项值，支持回答、拒绝及停止；插话使用同一会话的官方 `session/prompt`，等待所有关联回执后才结束当前运行，审批或提问未答时不发送。不把终端插话、原生提问与 MCP 表单混为一谈：CLI 1.5.24 的 MCP 表单路径仍未转发，原生提问已在独立连接验证。分支及重新生成按用户确认暂缓。源码与独立窗口已验证的范围、原始失败和待验收项见[原生会话交互](../../antigravity-session-interactions.md)。本轮尚未提交，`lastVerifiedCommit` 保持上轮已核验基线。

阶段 4 的离线回归、真实附件/权限/会话、长对话及高频更新结果见[综合验收记录](../../antigravity-acceptance.md)。连续交互组的两次超时已由隔离官方日志定位到模型容量不足的 HTTP 503 及官方内部重试，仍保留失败状态，待容量恢复后复测；不以成功重试替代完整组通过，也未完成安装候选和用户安装验收。

阶段 3 及综合验收中的两项边界修复已形成代码提交 `946fafa714c09b6f7c22908aeca251ca502dde90`。本次纯文档核验将能力引用绑定该已存在提交；以上未提交表述是此前验收时点的记录。用户已授权暂缓容量问题并构建本地测试安装候选，授权不包含合并、远端推送或发布；安装结果以对应候选审计及用户反馈为准。

## 2026-12-19 Codex 目录同步修复（本地候选）

新导入沿用原线程当前 CWD；仅伙伴配置来源为空时自动采用该目录作为默认值，已有默认值不变。旧导入保留真实执行目录；当前对话更换目录后以同一原生 ID 恢复。普通发送与计划继续显式传入同一目录，按 Main 已授权绑定查询线程状态，不再要求当前目录列表命中该线程。未知状态不触发本地记录删除。相关源码为 `src/main/conversation/CodexThreadLifecycleService.ts`；合成验证覆盖 `tests/unit/codexThreadLifecycleService.test.ts`、`tests/unit/codexThreadImport.test.ts`、`tests/unit/nativeSessionIpc.test.ts` 及现有适配器与界面测试。实际结果见[本轮说明](../../conversation-workspace-and-memory-details.md)。

本轮核验绑定已存在的代码基线 `4c6cfcbd3fe742f9260e308963e5dc9e64ed8676`，相关实现与测试文件已对照通过检查的源码快照核对。冻结候选的完整检查及安装结果另行记录；不把合成测试标为真实模型及安装包已通过。CC 与 Antigravity 的接入不变。

## 2026-12-18 对话目录与记忆详情

Codex、Claude Code 与直连伙伴的单聊可独立更换目录，保留原生线程及既有名称和说明；伙伴默认目录及其他对话保持原选择。原生登录、审批与工具接法不变。Antigravity 原会话跨目录恢复未通过真实连接核验，当前不开放更换入口；接回伙伴仍由宿主管理远端目录。

本轮绑定上方已存在且完成自动检查的代码提交。341 个测试文件、2416 项测试通过，保留既有 2 项待办；独立 Electron 的 Main／Preload／界面及重启恢复通过，深浅主题与三种窗口尺寸使用合成资料验证。真实原生账号、模型与安装包未在本轮验收；未打包、未推送、未发布。范围见[本轮说明](../../conversation-workspace-and-memory-details.md)。

## CC 与 Antigravity 导入补充（未提交源码）

两者导入均沿用原生会话当前 CWD，已有伙伴默认配置不变，空默认值自动采用导入目录；原生 ID 仅绑定独立导入对话。CC 读取最新有效会话记录，不用开头旧 CWD。Antigravity 通过官方列表发现并在选中后授权原目录，仍不支持更换原会话 CWD。CC 同 ID 跨目录恢复已用官方 CLI 2.1.292 和合成模型验证，真实账户及安装验收另记。

CC 普通和导入对话在后续未提交源码中统一接入原生重答；多轮使用官方 CLI 分支保留原生上下文，首轮没有前序位置时按用户确认保留原回复并提示暂不支持。目录更换不创建替代线程，原生重答则生成分支 ID。范围及验证见[CC 原生重答](../../claude-native-regeneration.md)。

新增 `NativeSessionImportService`、`nativeConversationImportIpc`、共享 `nativeSessionImport` 类型及 `nativeConversationImport`／`native-import-browser` 测试负责这些行为；原生执行适配器不变。本轮尚未提交，`lastVerifiedCommit` 和结构化代码引用保留原已核验基线，不把本轮代码追溯到该提交。后续获准提交并完成检查后单独绑定；[说明与证据范围](../../conversation-workspace-and-memory-details.md#cc-与-antigravity-导入目录统一未提交源码)。

## 导入 Codex 重答补充（未提交源码）

Codex 导入对话补齐现有重答及编辑重答入口，按官方原生轮次 fork，保留原始线程；当前窗口的执行 ID 成功后跟随分支变化，CWD／原运行时和原生权限保持。首轮仅在新分支裁定历史，不修改源线程；不复制可见聊天充当原生上下文。原始导入来源与当前执行 ID 独立保存，重复导入、历史、生命周期和重启同步跟随真实绑定；失败、取消、重复请求和恢复不额外调用模型。CC、Antigravity 及普通 Codex 执行路径保持既有规则。

新增代码 `src/main/conversation/CodexRegenerationService.ts`、`src/main/adapters/CodexRegenerationNative.ts` 与 `src/renderer/app/importedCodexRegeneration.ts`；对应单元、Main IPC、Renderer、6 组浏览器和两个官方 CLI 的合成服务验收见[本轮说明](../../conversation-workspace-and-memory-details.md#导入-codex-的原生重答未提交源码)。结构化核验仍绑定原存在提交，不将未提交的新实现计入旧候选；获得提交授权后单独绑定本轮代码。

CC 原生重答由 `ClaudeRegenerationService`、`ClaudeRegenerationNative`、现有 CLI Transport 和现有运行钩子承接。源会话只读、原生切点防止丢弃其他轮次，失败／取消恢复旧绑定，重启只补写已完成结果。普通和导入入口、引用／图片、压缩后恢复及真实官方 CLI 合成服务的范围见[验证记录](../../claude-native-regeneration.md#验证范围)；本轮源码未提交，不把上述代码追溯到结构化旧基线。

## v1.3.0-beta.2 接回伙伴

「接回现有伙伴」仅列出 CyberBoss（服务器版）、RikkaHub 和 Operit。原版 CyberBoss 需先在服务器端配置星丛桥接接口。重连时核对宿主当前线程，避免沿用过期的监听绑定。

本轮核验基线为 `0f80d04e8a5081584259900ac50253ab73b0e5e5`。接回入口、工具和线程恢复等相关回归通过 12 个测试文件共 114 项，合成单聊工具及群聊桥页面已在深浅主题下检查。实际宿主连接、安装和升级体验需单独验收。
