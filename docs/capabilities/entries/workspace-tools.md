---
{
  "name": "文件、命令与交付",
  "id": "asterium.workspace-tools",
  "appliesTo": [
    "api"
  ],
  "protocols": [
    "internal"
  ],
  "permissionBoundary": "文件限既有授权。默认/Full Native；可选 AppContainer+Job。普通审批仍走选定后端；非 Full 可单独申请仅本次 Native 命令审批，不变更设置或模式，不自动回退重放。",
  "status": "stable",
  "codeEntries": [
    "src/main/api/ApiAgentTools.ts",
    "src/main/execution/ExecutionGateway.ts",
    "src/main/execution/ExecutionPermissions.ts",
    "src/main/api/extensions/ExtensionLaunchBackend.ts",
    "src/main/security/PartnerWorkspaceStore.ts",
    "src/main/security/ArtifactRegistry.ts",
    "src/main/security/ArtifactBrowserLink.ts",
    "src/main/execution/ExecutionBackendRouter.ts",
    "src/main/execution/NativeCommandApproval.ts",
    "src/main/execution/SandboxExtensionLaunchBackend.ts",
    "src/main/execution/WindowsSandboxProcess.ts",
    "native/sandbox/WindowsSandboxHelper.cs",
    "src/main/security/ConversationAttachmentStore.ts",
    "src/main/security/attachmentThumbnail.ts",
    "src/main/agentIpc.ts",
    "src/renderer/components/chat/MessageAttachmentCards.tsx",
    "src/renderer/components/ui/Composer.tsx",
    "src/main/studio/StudioAttachments.ts",
    "src/main/project/ProjectWorkspaceStore.ts",
    "src/main/settings/projectDirectory.ts",
    "src/preload/preload.ts",
    "src/renderer/components/ui/useAttachmentTransfer.ts",
    "src/renderer/pages/ChatPage.tsx",
    "src/renderer/components/chat/MarkdownContent.tsx",
    "src/renderer/components/chat/FilePreviewPane.tsx",
    "src/main/project/ProjectTaskRuntime.ts",
    "src/main/project/ProjectTaskOrchestrator.ts",
    "src/main/project/ProjectWorkflowGenerationRuntime.ts",
    "src/main/security/localPath.ts",
    "src/main/notebook/PartnerProjectNotebookService.ts",
    "src/main/conversation/ConversationWorkspaceService.ts",
    "src/main/runtime/MessageRuntime.ts",
    "src/renderer/components/ui/ConversationWorkspacePicker.tsx",
    "src/main/conversation/CodexThreadLifecycleService.ts",
    "src/main/adapters/codexSessionFile.ts",
    "src/main/conversation/NativeSessionImportService.ts",
    "src/main/ipc/nativeConversationImportIpc.ts",
    "src/main/conversation/CodexRegenerationService.ts",
    "src/main/conversation/ClaudeRegenerationService.ts",
    "src/renderer/components/chat/runtimeOperationLabel.ts",
    "src/renderer/components/chat/toolPresentation.ts"
  ],
  "tests": [
    "tests/unit/apiAgentTools.test.ts",
    "tests/unit/commandExecution.test.ts",
    "tests/unit/executionPermissions.test.ts",
    "tests/unit/partnerWorkspaceStore.test.ts",
    "tests/unit/artifactRegistry.test.ts",
    "tests/unit/artifactBrowserLink.test.ts",
    "tests/unit/executionBackendRouter.test.ts",
    "tests/unit/sandboxCommand.test.ts",
    "tests/unit/sandboxProcessProtocol.test.ts",
    "tests/unit/nativeCommandApproval.test.ts",
    "tests/native-command-approval-smoke.mjs",
    "tests/unit/conversationAttachmentStore.test.ts",
    "tests/unit/attachmentThumbnail.test.ts",
    "tests/renderer/MessageAttachmentCards.test.tsx",
    "tests/renderer/ComposerAttachments.test.tsx",
    "tests/attachment-thumbnail-electron-smoke.mjs",
    "tests/unit/studioAttachments.test.ts",
    "tests/unit/projectWorkspaceStore.test.ts",
    "tests/unit/generalSettings.test.ts",
    "tests/renderer/StorageSettings.test.tsx",
    "tests/renderer/StudioComposer.test.tsx",
    "tests/renderer/NavigationFlows.test.tsx",
    "tests/renderer/MarkdownContent.test.tsx",
    "tests/renderer/FilePreviewPane.test.tsx",
    "tests/unit/partnerProjectNotebookService.test.ts",
    "tests/unit/projectTaskRuntime.test.ts",
    "tests/unit/conversationWorkspaceService.test.ts",
    "tests/unit/conversationWorkspaceHost.test.ts",
    "tests/conversation-workspace-desktop-smoke.mjs",
    "tests/unit/codexThreadLifecycleService.test.ts",
    "tests/unit/codexThreadImport.test.ts",
    "tests/codex-import-browser.mjs",
    "tests/unit/nativeSessionIpc.test.ts",
    "tests/unit/nativeConversationImport.test.ts",
    "tests/unit/claudeRegenerationService.test.ts",
    "tests/unit/codexRegenerationService.test.ts",
    "tests/renderer/RuntimeOperationWording.test.tsx"
  ],
  "docs": [
    "docs/release-status.md",
    "docs/capabilities/schema.md",
    "docs/native-command-approval.md",
    "docs/studio-attachments.md",
    "docs/data-isolation.md",
    "docs/automatic-test-isolation.md",
    "docs/development-data-isolation-progress.md",
    "docs/development-data-isolation-s5.md",
    "docs/agent-ipc-final-service-extraction.md",
    "docs/agent-ipc-final-service-granularity.md",
    "docs/agent-ipc-final-service-verification-20261124.md",
    "docs/conversation-workspace-and-memory-details.md",
    "docs/releases/1.2.0-beta.1.md",
    "docs/releases/1.2.0-beta.3.md",
    "docs/claude-native-regeneration.md",
    "docs/releases/1.2.0-beta.4.md"
  ],
  "lastVerifiedCommit": "b06b87164559f13a19ccfcdad01dd5f35768291c"
}
---

当前核验基线为 `b06b87164559f13a19ccfcdad01dd5f35768291c`（v1.2.0-beta.4）。本轮导入、CWD、原生重答、Runtime 与提示颜色代码已提交并检查；下文早期“未提交”及旧测试统计保留阶段来源，不表示当前仍未提交。源码检查、打包应用、安装器与用户安装验收各自记录，当前发布版本为 v1.2.0-beta.4，实际远端状态以发行页为准。

## 当前源码核验：2026-11-02 S5

本条绑定已存在的代码提交 `89a6c2dfd803b470690f1a2993d8ba729e981dca`；本次为纯文档核验，不使用自身或未来提交号。新项目默认根按当前环境的设置解析；创建前显示并确认最终完整路径，取消不创建文件。单项目选址继续保留，修改默认根只影响未来项目；无效自定义根报错、不自动回退。既有文件工具、授权、Full Native、沙箱与审批边界不变。

本轮最终完整离线回归为 213 文件／1672 通过／2 既有 TODO；另有真实 Electron 窄范围并行、renderer-only 及 mock 合同检查。没有新产品候选、安装升级、真实 API／CLI 会员服务或外部宿主人工验收。详见 [S5 审计](../../development-data-isolation-s5.md)。

## 单聊文件与交付

单聊正文中的本机文件链接按完整路径查询当前对话的交付记录。文件仍在时使用星丛预览；脚本、可执行文件和快捷方式只在资源管理器中定位。找不到交付或原文件已失效时给出提示，不读取未登记的文件。HTTP/HTTPS 链接仍交给默认浏览器。以上行为通过合成回归验证。

右侧「文件与交付」在当前单聊内按本地文件路径归组，显示同一路径最近一次交付及交付时间。不同路径的同名文件仍分开显示。聊天里的交付记录按原轮次保留，本地交付仍预览原文件当前内容。文件预览固定预留滚动条宽度。交付分组与时间使用合成数据验证，预览区在 Chromium 中实测正文布局稳定。

打开单聊或窗口重新获得焦点时，从交付登记表按实际路径读取最新交付并分批检查状态。状态刷新不追加单聊历史，历史消息按原交付 ID 打开文件。老日志中的交付清单仍可读取，后续写入只记录消息内的交付引用。列表读取失败时保留当前显示，离开单聊后丢弃旧请求结果。

交付登记表为每个规范化本地路径保存一份最新文件资料。历史交付 ID 保留所属对话、原交付时间和项目交付记录，通过文件引用打开最新版。同名但路径不同的文件各有自己的登记。旧登记表继续可读，下次保存登记表时写入新的结构。

「文件缓存」提供两项独立的历史快照清理。AI 交付快照只压缩现用单聊日志里已被后续记录替代的交付清单，保留消息、交付引用和迁移备份。用户附件快照只合并已经验证内容完全一致的内部副本，保留旧消息中的附件引用、不同版本和原始文件。两项均先扫描显示预计释放的空间，再由用户确认。扫描后发生变化、正在使用或无法验证的待清理文件会跳过。

当前开发源码支持右键单聊里的交付文件、工具生成图片入口、预览图片或标签页，也可右键交付列表。菜单可另存为、打开所在文件夹、用默认浏览器打开或保存到项目。聊天和预览入口可展开右栏，滚动到「文件与交付」对应条目。同路径的旧交付定位到当前最新一条。文件在本机时定位原文件，远端或内联文件定位星丛缓存。

浏览器入口由桌面主进程按已登记的交付 ID 解析文件，只向本机回环地址提供带随机令牌的单文件只读链接，两分钟后停止接受请求。常见图片、PDF 和纯文本可在浏览器中显示，HTML、Office 和其他格式以下载方式提供。Beta.5 代码基线通过合成文件和模拟桥接检查。交付菜单按打开与定位、保存、删除分组。安装版验收单独记录。

## 聊天附件拖放与粘贴

在本机 Codex、Claude Code、已接回伙伴和 API 伙伴的单聊中，选择、拖入或粘贴超过 20 MiB 的普通磁盘文件会自动生成「本地引用」草稿。发送时主进程校验会话和消息归属。本机与接回伙伴收到原路径，使用已有权限读取。启用工具调用的 API 伙伴按附件 ID 分段读取本轮选中的 UTF-8 文件，工具返回所请求的片段。API 伙伴对 PDF、Office、压缩包等格式仅接收元数据。卡片可以在文件夹中定位原文件，文件移走后显示不可用。核验使用合成文件和模拟连接。

单聊与群聊可将磁盘文件和图片拖入支持附件的输入框，或按 `Ctrl+V` 粘贴资源管理器复制的文件及剪贴板 PNG 截图，普通文本仍粘贴到正文。发送前可以预览或移除，并可和文字或其他受支持的附件一起发送。大小、数量及伙伴能力按该对话的附件规则校验。应用运行期间，待发送附件随原对话草稿暂存，切换对话后返回原输入框可继续编辑。完全退出应用会清理待发送附件。截图没有原文件路径，发送后保留独立快照，可预览或另存。真实伙伴收图仍待验收。

项目群中用户发送成功的附件另存一份到项目的 `uploads/`，单聊仍由用户手动选项目保存。「项目文件交付」浏览实际项目根目录，保留已有交付登记和原有项目目录。新建项目不再预建 `deliverables/`。本轮能力以 `efeb5445bf93510e2d3871aaee831aadfccad880` 为代码基线。相关自动回归使用合成数据；开发版已人工确认拖放、粘贴、项目群附件归档和项目文件交付。

## 历史阶段记录

文件、命令与交付的当前代码入口、测试和权限边界见以上元数据。

2026-11-02 S2 源码增量：默认项目根按当前环境设置解析，已有项目仍保留原位置；新建项目在星丛内弹窗显示最终完整位置并由用户确认，取消不写入项目文件。确认后由主进程重算位置，路径变化时要求重新确认。无效自定义目录报错，不自动回退或搬迁。权限和沙箱边界不变。验收与源码绑定见 [五阶段记录](../../development-data-isolation-progress.md)，S5 统一绑定此前已存在的代码提交；本段不将旧候选或旧 lastVerifiedCommit 记作本轮核验。

## 缩略图修复

src/main/security/attachmentThumbnail.ts 从主进程已解析授权的快照路径读取字节并生成有尺寸上限的缩略图；无扩展名快照不再交 Windows Shell 缓存。解码失败返回无缩略图，文件不存在/体积超限继续拒绝。MessageAttachmentCards.tsx 以会话与附件 ID 隔离卡片状态，缩略图失败不改写快照可用性，避免状态更新取消自身请求。附件读取、发送、会话及群聊授权沿用原存储校验，无数据迁移、无新命令权限。新增 unit/renderer 测试和 tests/attachment-thumbnail-electron-smoke.mjs 使用合成图片、独立临时目录，不读取用户连接或 Key；具体结果另记本轮收据。新代码提交存在后再绑定 lastVerifiedCommit，不以旧包或旧提交冒充本轮新基线。

本纯文档核验绑定已存在代码提交 `a2c23abe4e2462e5a32660c56c875026f2164e45`，其代码/测试与已通过的工作区字节一致。9 项真实 Electron 合成图片用例通过：无扩展名 PNG/JPEG 可生成缩略图，WebP/GIF 实测图标降级；这些是开发机合成验收，不代替新 r4 安装包的普通账户/真实伙伴验收。

Windows 沙箱为实验能力；Full 使用 Native，普通审批不授予沙箱外执行能力。

此前核验曾绑定已存在的本轮代码基线 `bff2507f7dfab0cfca4436e7b754b2557554d3de`，已核对所列代码、测试和文档在该提交中存在。此绑定说明实现来源，不继承旧开发仓库、旧候选包或旧测试电脑的验收归属。

维护者已确认发布副本首次启动为空白。最终提交的完整自动检查、安装器构建及后续普通账户安装验收分别记录于独立候选报告；源码核验或模拟结果不代表真实 API、外部宿主或普通账户安装通过。

本轮仅修复 PowerShell 命令输出的 UTF-8 编码，使中文临时路径与子进程工作目录正确传回。原有中文路径断言保持，未扩大执行权限或变更 Codex 接入。


## 首版补齐阶段

附件存储新增群聊账本到当前 group:v3 原生会话的只读解析关联，Main 限制为该群已发布且处于输入序号边界内的附件 ID。未注册、其他群或单聊不能经该解析器读取；原生绑定释放只清理关联，不删除群聊快照。API 文本读取和原多模态能力继续复用现有实现。本项不新增命令权限、沙箱或认证体系；Full 原生命令沿用当前 Windows 账户授权语义。

本阶段的核验来源是代码提交 `a4a5ace1446b0a2601099cae337c21fbb56a8fb8`，之前的真实来源 `bff2507f7dfab0cfca4436e7b754b2557554d3de` 仍在历史中保留。全套检查及新包验收结果另见独立候选报告；不继承旧候选验收归属。

最终业务辅助逻辑收尾的源码与合成回归核验绑定 `4ed57df4cab29444a48ad9f8b128e1dbc0ad5045`。模块归属与颗粒度审查见新增文档；既有工具、权限、协议和界面行为保持不变。该核验不扩展真实服务验收范围。

## 2026-12-19 Codex 目录同步修复（本地候选）

导入时的当前目录由 Main 从用户所选原生线程的当前 CWD 核验授权并原子写入；已有伙伴默认目录不变，仅在默认值为空时采用线程目录。Renderer 不能通过导入或 checkpoint 伪造目录选择。旧导入保持其实际目录，后续显式切换仍检查运行锁、排队和目录版本。Codex 每轮执行 CWD、沙箱写入根及 runtime roots 使用同一来源，附加授权目录维持原约定。

Main 按当前伙伴的单聊绑定与原运行时查询元数据，不新增私有数据库读取。查询中的撤销或删除使迟到结果失效；未知、目录列表缺席和通信异常不作为删除证据。实现与合成测试范围见[本轮说明](../../conversation-workspace-and-memory-details.md)。本轮核验绑定已存在的代码基线 `4c6cfcbd3fe742f9260e308963e5dc9e64ed8676`；冻结候选构建与安装验收结果分别记录。

## 2026-12-18 对话目录与记忆详情

单聊的有效 CWD 由主进程保存的对话选择解析，伙伴的附加授权目录继续共享。更换目录不扩大到其他对话、不迁移文件、不构成项目间沙箱隔离。过期目录版本及撤销授权在执行前复查；修改默认目录之前先固定尚无独立选择的旧对话。

本轮绑定上方已存在且完成自动检查的代码提交。341 个测试文件、2416 项测试通过，保留既有 2 项待办；独立 Electron 的 Main／Preload／界面及重启恢复通过，深浅主题与三种窗口尺寸使用合成资料验证。真实原生账号、模型与安装包未在本轮验收；未打包、未推送、未发布。范围见[本轮说明](../../conversation-workspace-and-memory-details.md)。

未提交源码补充：CC、Antigravity 导入对话的 CWD 由主进程确认所选原生会话，不跟随已有伙伴默认值；仅空默认值自动采用。CC 后续换目录仍按同一原生 ID 恢复，Antigravity 仍限定原目录。界面不能伪造导入来源、目录或线程 ID，跨伙伴／工作室不能冒用单聊导入。执行、审批和受管文件权限继续沿用既有路径。结构化核验引用保持原提交，新增服务与测试的本轮结果见[目录说明](../../conversation-workspace-and-memory-details.md#cc-与-antigravity-导入目录统一未提交源码)。

Codex 导入重答另行补齐：当前对话继续使用自己的 CWD 和原始运行时，原生 fork 生成新 ID 后由 Main 更新当前绑定。重答不会修改伙伴默认目录、移动文件、撤销原生工具的旧文件改动或扩大授权。重启、失败及取消按持久分支状态恢复，不循环执行模型。相关代码与未提交验收边界见[原生重答说明](../../conversation-workspace-and-memory-details.md#导入-codex-的原生重答未提交源码)。

CC 普通／导入单聊的原生重答同样沿用当前对话 CWD、原生 CLI 和既有审批，不撤销旧文件操作。首轮无原生前序位置时保留原回复，不创建替代会话；其他轮次按官方切点分支并校验丢弃范围。未提交实现及原生验证边界见[CC 原生重答](../../claude-native-regeneration.md)。
