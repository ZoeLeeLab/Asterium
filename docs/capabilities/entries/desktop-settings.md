---
{
  "name": "桌面通用设置",
  "id": "asterium.desktop-settings",
  "appliesTo": [
    "api",
    "local_cli",
    "existing_thread"
  ],
  "protocols": [
    "internal"
  ],
  "permissionBoundary": "仅桌面用户通过已校验的固定 IPC 修改本机设置，不提供给伙伴工具，不授予工作区、扩展或成员权限。",
  "status": "experimental",
  "codeEntries": [
    "src/shared/generalSettings.ts",
    "src/main/settings/GeneralSettingsStore.ts",
    "src/main/settings/windowsScreenshotShortcut.ts",
    "src/renderer/components/settings/GeneralSettingsView.tsx",
    "src/renderer/components/settings/AboutSettingsView.tsx",
    "src/renderer/pages/SettingsPage.tsx",
    "src/main/settings/DesktopLifecycle.ts",
    "src/main/main.ts",
    "src/renderer/app/sendShortcut.ts",
    "src/renderer/components/chat/ConversationSearch.tsx",
    "src/main/conversation/SingleChatHistoryStore.ts",
    "src/main/conversation/SingleChatHistoryIndex.ts",
    "src/main/conversation/SingleChatToolOutputs.ts",
    "src/renderer/components/chat/TurnTimeline.tsx",
    "src/renderer/app/useSingleChatTimeline.ts",
    "src/renderer/components/chat/TurnNavigator.tsx",
    "src/renderer/components/chat/MarkdownContent.tsx",
    "src/renderer/components/layout/AppNavigation.tsx",
    "src/renderer/pages/ChatPage.tsx",
    "src/main/settings/DesktopNotifications.ts",
    "src/main/settings/windowsStartup.ts",
    "src/renderer/app/DesktopNotificationNavigation.tsx",
    "src/main/execution/ExecutionBackendRouter.ts",
    "src/main/agentIpc.ts",
    "src/main/settings/betaIdentity.ts",
    "src/shared/appRelease.ts",
    "scripts/windows-installer-config.mjs",
    "scripts/build-windows-candidate.mjs",
    "scripts/windows-installer-templates.mjs",
    "scripts/prepare-source-materials.mjs",
    "tools/installer/installer.nsh",
    "tools/installer/windows-shell.nsh",
    "src/shared/appUpdates.ts",
    "src/main/settings/AppUpdateService.ts",
    "src/renderer/app/useAppUpdates.ts",
    "src/renderer/app/UpdateNotice.tsx",
    "src/main/settings/runtimeEnvironment.ts",
    "src/shared/runtimeEnvironment.ts",
    "src/main/settings/projectDirectory.ts",
    "src/renderer/components/settings/StorageSettingsView.tsx",
    "src/shared/desktopBridge.ts",
    "src/shared/desktopIpc.ts",
    "src/preload/preload.ts",
    "tools/acceptance/Start-AsteriumAcceptance.ps1",
    "src/main/conversation/historyProjectionWorker.cjs",
    "src/main/conversation/SingleChatMessageStore.ts",
    "src/main/automation/AutomationTargetPolicy.ts",
    "src/renderer/components/ui/StartupStatus.tsx",
    "src/renderer/styles/startup.css",
    "src/renderer/app/useSingleChatHistory.ts",
    "src/main/settings/StartupWindowService.ts",
    "src/shared/startupWindow.ts",
    "src/preload/startupPreload.ts",
    "src/renderer/startup.html",
    "src/renderer/startup.tsx",
    "src/renderer/app/App.tsx",
    "src/main/settings/DesktopNotificationCards.ts",
    "src/main/settings/notificationCardWindow.ts",
    "src/shared/notificationCards.ts",
    "src/preload/notificationPreload.ts",
    "src/renderer/notification.html",
    "src/renderer/notification.tsx",
    "src/renderer/components/notifications/NotificationCards.tsx",
    "src/renderer/components/notifications/useNotificationAppearance.ts",
    "src/renderer/components/ui/SegmentedControl.tsx",
    "src/renderer/components/settings/PartnerCapabilitiesView.tsx",
    "src/renderer/components/settings/CapabilityConfigurationCards.tsx",
    "src/renderer/components/settings/CapabilityConfigurationDetail.tsx",
    "src/renderer/components/settings/partnerBuiltInCapabilities.ts",
    "src/renderer/components/layout/WorkspaceShortcuts.tsx",
    "src/shared/mail.ts",
    "src/main/ipc/mailIpc.ts",
    "src/main/mail/MailAccountStore.ts",
    "src/main/mail/MailService.ts",
    "src/renderer/components/settings/mail/MailSettingsView.tsx",
    "src/renderer/components/settings/mail/MailAccountEditor.tsx",
    "src/renderer/components/settings/mail/MailPartnerSettings.tsx",
    "src/shared/qq.ts",
    "src/main/ipc/qqIpc.ts",
    "src/main/qq/QQService.ts",
    "src/main/qq/QQRuntimeBridge.ts",
    "src/main/qq/QQJobStore.ts",
    "src/renderer/components/settings/qq/QQSettingsView.tsx"
  ],
  "tests": [
    "tests/unit/generalSettings.test.ts",
    "tests/unit/windowsScreenshotShortcut.test.ts",
    "tests/renderer/GeneralSettings.test.tsx",
    "tests/renderer/AboutSettings.test.tsx",
    "tests/empty-start-browser-smoke.mjs",
    "tests/unit/desktopIpc.test.ts",
    "tests/unit/desktopLifecycle.test.ts",
    "tests/general-settings-smoke.mjs",
    "tests/renderer/SendShortcut.test.tsx",
    "tests/renderer/NavigationFlows.test.tsx",
    "tests/long-chat-browser.mjs",
    "tests/renderer/SingleChatHistoryCutover.test.tsx",
    "tests/single-chat-history-electron.mjs",
    "tests/unit/singleChatHistoryIndex.test.ts",
    "tests/unit/singleChatHistoryStore.test.ts",
    "tests/unit/desktopNotifications.test.ts",
    "tests/renderer/DesktopNotificationNavigation.test.tsx",
    "tests/unit/executionBackendRouter.test.ts",
    "tests/unit/betaIdentity.test.ts",
    "tests/unit/windowsInstallerConfig.test.ts",
    "tests/unit/windowsInstallerTemplates.test.ts",
    "tests/unit/sourceMaterials.test.ts",
    "tests/windows-installer-shell-smoke.mjs",
    "tests/unit/appUpdateService.test.ts",
    "tests/renderer/AppUpdates.test.tsx",
    "tests/unit/runtimeEnvironment.test.ts",
    "tests/profile-isolation-smoke.mjs",
    "tests/unit/acceptanceLauncher.test.ts",
    "tests/renderer/StorageSettings.test.tsx",
    "tests/unit/autoTestIsolation.test.mjs",
    "tests/renderer/LocalArtifactLinkMenu.test.tsx",
    "tests/renderer/TurnTimelinePresentation.test.tsx",
    "tests/chat-sidebar-browser.mjs",
    "tests/unit/startupHistoryReads.test.ts",
    "tests/renderer/StartupStatus.test.tsx",
    "tests/startup-responsiveness-smoke.mjs",
    "tests/unit/startupWindowService.test.ts",
    "tests/startup-window-electron.mjs",
    "tests/unit/desktopNotificationCards.test.ts",
    "tests/renderer/WorkspaceShortcuts.test.tsx",
    "tests/renderer/SettingsPage.test.tsx",
    "tests/renderer/McpSettingsView.test.tsx",
    "tests/renderer/SkillSettingsView.test.tsx",
    "tests/renderer/MailSettingsView.test.tsx",
    "tests/mail-browser.mjs",
    "tests/mail-desktop-smoke.mjs",
    "tests/unit/qqService.test.ts",
    "tests/unit/qqRuntime.test.ts",
    "tests/unit/qqIpc.test.ts",
    "tests/unit/qqJobStore.test.ts",
    "tests/unit/qqTransport.test.ts",
    "tests/unit/qqActivityDelivery.test.ts",
    "tests/qq-browser.mjs",
    "tests/qq-desktop-smoke.mjs"
  ],
  "docs": [
    "docs/release-status.md",
    "docs/single-chat-storage-stage-2.md",
    "docs/single-chat-storage-stage-3.md",
    "docs/single-chat-storage-stage-4.md",
    "docs/data-isolation.md",
    "docs/development-and-validation.md",
    "docs/releases/0.1.0-beta.1-r1.md",
    "docs/releases/0.1.0-beta.1-about-fix.md",
    "docs/client-updates.md",
    "docs/releases/0.1.0-beta.1-r2.md",
    "docs/releases/0.1.0-beta.1-r3-licensing.md",
    "COPYRIGHT.md",
    "ASSET_LICENSE.md",
    "BRANDING.md",
    "CREDITS.md",
    "docs/development-data-isolation-s1.md",
    "docs/automatic-test-isolation.md",
    "docs/development-data-isolation-progress.md",
    "docs/development-data-isolation-s5.md",
    "docs/startup-responsiveness.md",
    "docs/startup-window-handoff.md",
    "docs/ui-guidelines.md",
    "docs/releases/0.1.0-beta.10.md",
    "docs/mail-connections.md",
    "docs/mail-implementation.md",
    "docs/qq-connections.md",
    "docs/qq-implementation.md",
    "docs/releases/1.0.0-beta.15.md",
    "docs/releases/1.1.0-beta.1.md",
    "docs/versioning.md"
  ],
  "lastVerifiedCommit": "0f80d04e8a5081584259900ac50253ab73b0e5e5"
}
---

独立启动窗核验绑定代码提交 `3c73e73644e5e9b98b3010140b7994f69c20508b`：520×450 无边框启动窗只负责动画和失败重试／退出，使用专用受限 Preload。主窗口隐藏到资料就绪及实际路由经过绘制机会，再立即交接，不等待动画结束；重复唤回不能绕过就绪条件。原窗口生命周期通过独立、固定枚举、校验当前顶层 frame 的启动 IPC 管理，不授予资料、文件、凭据或伙伴工具权限。默认全量 2149 项、真实隔离窗口四场景、历史恢复和其他检查范围见[窗口交接记录](../../startup-window-handoff.md)，不追溯到旧包；候选收据另记冻结来源及打包验收。

启动响应性修复核验绑定已存在的代码提交 `7d82b8541a53b14a8ee8252d6d7ea68ed19683c1`：自动化目标列表仅读取会话元信息，必要的完整消息投影在只读 Worker 中执行；历史就绪前显示已确认的圆润星形动画，开场一次、等待时轻量循环，资料就绪即进入主界面，不等待动画播完。无产品名称或模拟窗口控件；减少动画时静态显示，读取失败停止动画并可手动重试。未新增工具、IPC 或权限，仍沿用现有历史分页和恢复机制。默认全量 2140 项、定向、类型、Lint、隐私、真实浏览器与隔离 Electron 核验范围见[启动响应性记录](../../startup-responsiveness.md)，不追溯到已安装包；私用包的冻结来源和构建验收另记于候选收据。

既有 Bug 修复提交 `8bbec45d55d93ce0d1a7adc754f6447fba414fcc` 修复单聊伙伴列表的滚动条横向位移与手动折叠问题，并曾加入正文复制、引用菜单。本轮工作区撤回误加的整段回复菜单，保留原有选中文字引用；正文中的本机交付文件链接右键复用现有交付文件菜单，提供浏览器打开、文件夹定位、交付列表定位、复制路径、另存为与保存到项目。左键仍沿用预览和启动器定位规则。链接由现有对话交付校验接口解析，不新增 IPC；已关闭或已切换对话的异步菜单结果会丢弃。回归入口为 `LocalArtifactLinkMenu.test.tsx`、`TurnTimelinePresentation.test.tsx`、`NavigationFlows.test.tsx` 和 `chat-sidebar-browser.mjs`。本轮核验绑定已存在的代码提交 `148fc82fd03f78d298b29fd880363dc76daa5bd5`；73 项针对性回归、独立 Chromium 检查、类型、Lint、隐私与能力检查通过，不追溯到此前安装包。

## 当前源码核验：2026-11-02 S5

本条绑定已存在的代码提交 `89a6c2dfd803b470690f1a2993d8ba729e981dca`；本次为纯文档核验，不使用自身或未来提交号。S1–S4 已实现 daily/dev/acceptance/autotest 启动资料隔离、真实规范化路径与 Windows junction／符号链接检查；开发与验收明确标记环境，只有日常安装版注册自启动及执行安装更新。通用设置可为当前环境保存默认项目位置，失败保留原值，旧项目不搬迁。候选启动器只处理显式指定的独立候选和批次，SHA-256 计算不跳过。

本轮最终完整离线回归为 213 文件／1672 通过／2 既有 TODO；另有真实 Electron 窄范围并行、renderer-only 及 mock 合同检查。没有新产品候选、安装升级、真实 API／CLI 会员服务或外部宿主人工验收。详见 [S5 审计](../../development-data-isolation-s5.md)。

## 片羽匣（开发版）

单聊收藏、纸笺阅读窗、本机标注及独立核验记录见[片羽匣](feather-box.md)。

## 搜索当前单聊

单聊顶部的放大镜可搜索当前对话中渲染的消息正文。搜索栏按匹配消息计数，高亮关键词，支持用上下箭头按钮或 Enter、Shift+Enter 跳转。Esc 可关闭搜索栏。切换单聊时清空关键词。左栏的聊天记录搜索按对话筛选，工具卡、引用卡和附件名不计入当前正文搜索。

当前搜索核验绑定代码提交 `a8c1a7838c732fa834d23cc463dff39d393f44cb`。67 项相关渲染层测试通过。另用独立 Chromium 环境确认跨 Markdown 行内格式高亮、定位和键盘操作。当前单聊搜索随 Beta.3 安装包交付。

## 浏览单聊回合

当前开发源码的单聊回合刻度在消息区左边独立滚动，隐藏滚动条。打开长聊天时从最近回合附近开始，滚轮或触控板可查看更早的回合，鼠标悬停可看摘要。点击或用方向键、Enter 选中刻度可以跳到对应消息。

`node tests/long-chat-browser.mjs` 使用生产构建的渲染器和 300 轮合成对话，验证刻度高度、独立滚动、悬停摘要、点击与键盘跳转，以及回复中跳到旧回合后不会被拉回底部。测试同时确认委派记录实际变化时仍更新界面，并检查空闲、流式回复中和 Chromium 中文组字输入。委派快照内容未变时跳过刷新，旧消息的 Markdown 内容不变时复用渲染。中文组字通过浏览器注入，未做 Windows 原生输入法或安装包人工验收。

本轮核验绑定已存在的代码提交 `491c09e4e30e53b3dc80f179a79025c192ba3e40`。最终浏览器样本中，三种输入场景都未出现达到 50 毫秒的主线程长任务，回复样本期间收到 68 个合成片段。81 项相关渲染层测试、类型检查及改动范围的 lint 通过。

## 截图快捷键

在「设置 → 通用 → 消息发送」可以查看截图快捷键 `Ctrl+Shift+A`。它只在星丛窗口有焦点时打开 Windows 截图工具。Windows 默认的 `Win+Shift+S` 仍由系统处理。截图后可回到单聊，用 `Ctrl+V` 加入待发送附件。旧版保存的组合键留在资料文件中，供旧版读取。自动测试覆盖固定按键、窗口焦点、长按以及旧设置兼容性。

## 历史阶段记录

桌面通用设置的当前代码入口、测试和权限边界见以上元数据。

Beta 固定使用独立安装身份和默认资料目录，保留显式 user-data-dir，不自动迁移旧资料。安装器为当前用户提供首次默认勾选的快捷方式选择及默认不勾选的完成页启动；记住取消选择，卸载保留资料。源码配置与单元检查不代表普通账户安装、重装、提权或实际页面已通过。

此前关于页阶段核验绑定已存在代码提交 `ae4e3e55f9afc1d07ed9d97d6b8927ca83f782d1`，不继承旧候选验收归属。安装器配置此前绑定的代码提交 `a8e9907cb3c56510000f04902ed9d84005a87fe4` 保留在历史中，本次未修改该实现。构建和人工验收分别以新候选独立报告为准；模拟、源码及配置核验不代表真实服务或普通账户验收通过。

安装器自定义函数移到对应页面钩子内声明，确保 NSIS UI 宏与可执行文件常量已加载。首次失败的编译日志及中间产物独立保留；普通账户实际安装仍待验收。

默认安装文件夹固定为 Asterium Beta，程序仍为 Asterium.exe；NSIS 中文 include 使用明确 UTF-8 BOM。安装标识、资料目录和快捷方式继续独立，后续 Beta 沿用。

当前用户安装明确关闭 packElevateHelper，不将未使用的 elevate.exe 注入应用载荷。最终安装器须与审计的应用文件逐项一致，源配置检查不代替普通账户安装验收。

关于页已启用，展示来源于 package.json 的版本、产品定位、数据与连接简述和当前发行状态。第三方声明及收集的许可证原文按需离线加载为纯文本，不触发外部访问或授予新权限；项目许可证、签名及更新功能的未完成状态明确展示。相关设置 32 项回归及 7 项隔离浏览器检查通过，未重新运行 CLI 联调或完整产品验收；此修复尚未纳入新的应用包，具体边界见关于页补齐记录。


## 首版补齐阶段

本轮精简关于页，接入用户控制的 GitHub Releases 检查、下载、取消、大小及 SHA-256 校验、安装前复核和退出确认；自动检查与测试版偏好持久化。更新固定使用维护者配置的公开源，无私人 Token，不向伙伴工具开放，不自动下载或安装。当前公开仓库未绑定，候选显示未配置并且不请求网络；模拟测试与真实 GitHub 升级严格区分。未配置代码签名，项目许可证尚未落地。

当前 lastVerifiedCommit 绑定已存在代码提交 `a4a5ace1446b0a2601099cae337c21fbb56a8fb8`，之前的真实来源 `ae4e3e55f9afc1d07ed9d97d6b8927ca83f782d1` 仍在历史中保留。全套检查及新包验收结果另见独立候选报告；不继承旧候选验收归属。


桌面测试维护阶段将 general-settings-smoke 的旧入口与示例状态假设更新为明确的隔离合成夹具，并核对关于页未配置更新源。产品实现未变，当前核验源更新为已存在提交 `9de9e5390fad6f4893ec4fce01ccd532bcbd7084`；实际打包桌面执行仍以新候选报告为准，不把脚本静态检查写成运行通过。其他四条首版补齐能力继续引用原实现提交。

## 许可与安装器收尾阶段

本阶段源码已加入项目许可、素材范围、品牌说明和致谢，关于页按需展示实际原文；此前段落中的“许可证尚未落地”描述原阶段候选。安装器的 shell 操作改用 Windows COM 与现有 System 插件，保持当前用户、Beta 身份和资料边界，没有改变伙伴工具、连接认证或原生权限模式。原生诊断仅验证合成链接与合成 AppID，不代表新安装器、真实固定项或卸载重装已验收。详见 [本轮版本记录](../../releases/0.1.0-beta.1-r3-licensing.md)。

本阶段绑定已存在代码提交 `b9ceac7c15e337bc7f39cb328c8ca617b388b12b`，以纯文档核验提交更新来源；不改变前述历史阶段的实际归属。207 个测试文件中 1623 项通过、0 失败、2 个既有 TODO；类型、lint、能力、依赖、源码隐私与链接、声明原文、14 份源码材料、隔离浏览器和原生诊断检查通过。未构建本阶段产品安装包，完整包与普通账户人工验收仍待后续候选。其余 15 条能力条目未受功能影响，保留各自原真实引用。

### 公开更新源地址绑定（2026-11-01）

维护者已手动创建 `ZoeLeeLab/Asterium`，源码已绑定该公开地址。只读核验为公开空仓库，分支及 Release 列表为空；真实资产下载及升级验收仍待发行版本就绪后进行。已配置地址的源码实例可以发起公开检查；旧候选不受此次源码修改影响。本阶段不新增下载权限或自动安装，也不上传任何内容。lastVerifiedCommit 在代码提交存在并核验后以纯文档提交绑定，不用旧候选测试证明本次绑定。

本阶段以纯文档提交绑定已存在基线 `bee7e4bfc1a3076b42cdeb69868552b748879d73`。运行通道和更新源实现来自 `7a1f2f3c69eabdd6c20bf220b22ee9a10f8132c6`，该提交的更新/关于页 20 项针对性测试通过；后续两笔仅把源码维护的桌面脚本更新为已配置公开源的断言并等待 IPC 状态，语法/静态检查通过，不将其写为打包执行已通过。本轮最终全套检查与新包的实际桌面执行另记候选收据。其余 15 条能力保留原真实基线。

首轮冻结提交 `8ed99d9e893354c41d6f364a7d49df305f4e9b48` 的全套 207 个文件、1624 项测试及四版官方 CLI 共 76 个合成用例通过；随后应用构建遇到 Windows 的 LICENSES/licenses 冲突而失败，不能写为产品候选通过。资源路径修复已存在于 `031e04d295567dd0562b07769cc3fb846d8c2b89`，本纯文档提交将当前元数据绑定该代码基线；不改变原文、产品权限或更新通道，完整重新检查和新产物结果仍以新候选收据为准。

## 2026-11-02 S1 未提交源码增量

S1 已于 `ea6634abec534eedd07d65dec8853d4a4b30a315` 本地提交。接续 S2 增加通用设置中的文件位置管理，用户可为当前环境选择默认项目保存位置；失败保留原设置，已有项目不搬迁，资料目录只读。S2 验收和后续绑定统一记录在 [五阶段记录](../../development-data-isolation-progress.md)，S5 再以纯文档提交绑定已存在代码基线。

S3 增加独立 PowerShell 验收启动器，固定 acceptance profile、批次、端口和独立资料目录，回执含候选 SHA-256，提供不启动／不写资料的 DryRun。脚本不安装、不清理、不修改系统环境或既有候选；此阶段仅验证合成候选的参数及目录边界，不冒充新产品候选或完整手工验收。

S4 将自动测试入口迁到独立运行目录，autotest 显式入口通过进程局部变量保留分配前的系统临时根用于布局核验；日常／开发启动不读取该测试变量。产品权限和正式资料路径不变。测试生命周期、清理边界及非真实联调范围见 [自动测试隔离](../../automatic-test-isolation.md)，代码基线由 S5 另作纯文档绑定。

本轮源码增加 daily/dev/acceptance/autotest 启动环境，源代码默认开发资料，安装版默认日常资料；在业务存储创建前检查真实规范化路径、Windows junction／符号链接与目录归属。userData、sessionData 和运行临时目录独立，窗口／托盘明确标记环境，仅日常安装版注册自启动和执行安装更新。实现入口另含 src/main/settings/runtimeEnvironment.ts 和 src/shared/runtimeEnvironment.ts；新文件尚未提交，待获授权建立代码基线后补入结构化 codeEntries 并核验绑定。项目位置设置页尚未实施。

lastVerifiedCommit 保留原已提交基线，不代表本轮未提交实现已绑定。仅完成启动隔离与最小并行核验，不继承旧候选验收；结果与后续停点见 [S1 记录](../../development-data-isolation-s1.md)。

## 日常版应用资料目录

日常版可在“通用设置 → 文件与存储”选择应用资料目录。可使用已迁移的资料，或确认用空目录建立一套新资料。退出再启动后生效。覆盖安装沿用选择，目录失效时启动会提示原路径。详见[数据目录与隔离验收](../../data-isolation.md)。

## 单聊本地历史迁移（Beta.5 工作区）

桌面首次启动把旧单聊和应用资料校验后切换到主进程管理的目录。用户消息先保存再发送，工具返回和助手回复结束时写入历史。恢复显示已保存的内容和中断状态。旧资料保留为回退来源，激活后不会再次导入。当前源码与隔离验证范围见 [第二阶段记录](../../single-chat-storage-stage-2.md)。核验来源为已存在的第二阶段代码提交。

## 单聊即时发送反馈（当前工作区）

提交普通单聊消息后，输入框立即清空，正文和待发附件在聊天区显示为「发送中」。本地校验和保存完成后，星丛向伙伴发出请求。发送准备失败时恢复原草稿，同时保留期间输入的新内容。合成回归覆盖磁盘与附件处理延迟、保存失败和重试。

## 单聊分页和历史搜索（当前工作区）

桌面用可重建的本地 SQLite 索引定位会话历史。启动只加载当前会话的近期正文，旧页可按需翻阅，支持中文历史搜索和跳转。左侧刻度仍可滚动和点选。代码与验收边界见 [第三阶段记录](../../single-chat-storage-stage-3.md)。结构化来源绑定已经核验的第三阶段提交。

## 大型单聊工具输出（第四阶段）

大型工具详情在星丛当前资料目录按单聊保存。聊天日志和 SQLite 只保存展示信息及引用，界面沿用原有工具摘要。保存失败沿用聊天历史的重试和错误提示，删除单聊会清理它的输出文件。核验来源为已存在的界面兼容修正提交，实施范围见 [实施与验证记录](../../single-chat-storage-stage-4.md)。

通用、外观、更新、MCP 和伙伴日记的启用选项使用统一尺寸的滑动开关。批量选择、技能选择与确认项仍使用勾选框。

设置中的「伙伴能力中心」集中展示内置能力。内置卡片可按本地伙伴、API 伙伴或接回伙伴查看。本地卡片标明适用的 CLI，API 卡片展示工具名、使用条件和对话中的运行时提示示例。接回伙伴只展示可从连接记录确认的能力，打开页面不会探测远端。

可配置能力分为 MCP、Skills、服务连接和网络配置。「群聊接入」与「单聊工具」分别使用独立卡片，扩展详情可返回总览。DuckDuckGo Lite 和 Bing RSS 的连接说明直接显示在卡片上。API 工具的运行中和结束提示按实际出现的文案同一行展示。

入口为 [伙伴能力中心](../../../src/renderer/components/settings/PartnerCapabilitiesView.tsx) 和 [能力展示规则](../../../src/renderer/components/settings/partnerBuiltInCapabilities.ts)。

## 桌面卡片提醒与共用控件

Beta.11 提醒规则核验绑定已存在的代码提交 `fae8666be58805069dbd4d41318bebd9ffb7ad86`：自动提醒限制为主窗口完成启动后的最小化或托盘状态；正常显示的失焦窗口及启动阶段不弹出，手动预览仍可使用。验证覆盖启动、可见失焦、最小化、托盘、恢复及旧事件不补弹。相关 7 个测试文件共 44 项通过；类型检查、定向 Lint、渲染器生产构建、能力词典与隐私检查通过。本轮尚未构建安装包，不继承前述打包及人工验收结论。版本与发布规则见[版本号与修复发布](../../versioning.md)。

通用设置的“桌面提醒”提供桌面卡片与系统通知两种呈现方式，保留任务完成、等待审批及自动化失败的分类设置，并提供预览按钮。默认卡片由独立窗口显示，跟随主题和文字偏好，点击后使用原有通知导航返回对应目标。普通卡片约八秒收起，悬停时暂停，审批处理或对应运行结束后收起。窗口延迟创建，队列有界，退出时统一清理。

界面采用共用滑动开关与分段选择。内置能力类别、显示模式、思考模式及通用设置中的少量固定选项使用分段选择。MCP 和 Skill 的伙伴绑定使用开关，每周日期使用多选按钮。批量操作保留复选框。设置分区同步路由，单聊与群聊入口统一命名为“伙伴能力中心”，群聊接入保留独立配置入口。规范与验收范围见 [UI 规范](../../ui-guidelines.md)。

桌面卡片与共用控件核验绑定代码提交 `8d2d72855667772921c0d60877f5a2f64efc5cb5`：完整自动测试 307 个文件、2206 项通过，另有 2 项既有待办。隔离打包窗口验证通用设置保存重载、卡片专用桥接、不抢焦点、关闭及回到主窗口、托盘与二次启动恢复，未调用真实模型。浏览器界面检查覆盖单聊与群聊入口、API 表单、通用与外观设置、五套主题、2K 常用可用宽度及 1280px 大字号。普通账户覆盖安装与真实业务通知继续人工观察，冻结候选的打包验收另记。

增量设置保存核验绑定代码提交 `c08634164d323a68ca5cf207cbbfa6573419812c`：迁移默认值只用于读取存量设置，增量修改仅合入显式字段。新增回归覆盖选择系统通知和关闭更新后，再改审批开关、快捷键并重新读取，原有选择保持不变。相关 21 项测试通过，完整冻结候选检查另记。


## 邮箱接入源码增量（2026-12-14，本地已提交，未发布）

当前邮箱任务分支新增 QQ／163 只读查询、单聊伙伴授权和托管邮件提醒。Codex 仅在新线程注册新增查询工具，旧线程可通过程序预取接收提醒；Claude Code 与直连伙伴沿用现有注册路径。Antigravity、接回伙伴、群聊和工作室不开放邮箱工具。每个邮箱独立设置提醒，一位伙伴负责定时提醒，其他获授权伙伴仍可按需查信；选择接收对话和时间后保存即生效，页面告知相应模型额度。未授权伙伴时不查信或提醒，不改变原生登录、线程与权限规则。本轮新增能力已核验并绑定已存在的代码提交 `710d4d0cd01a949a29d9aa51e0aec39399f85f54`；真实邮箱、伙伴主动提醒和安装包仍分别待验收，不沿用此前候选的结论。模块、合成验证与待真实验收项见 [邮箱实施记录](../../mail-implementation.md) 和 [邮箱使用说明](../../mail-connections.md)。


QQ 工作分支原型的范围及待验证项见 [QQ 连接说明](../../qq-connections.md) 与 [实施记录](../../qq-implementation.md)。QQ 源码已本地提交，定向复核 6 个测试文件、19 项通过，核验绑定已存在代码提交 `98611dfdac03ad60ff741a30580cc37d6bfd592b`。Beta.15 安装候选、真实 QQ 及原生伙伴实际往返分别记录，不沿用已有邮箱或发行版的结论。

## v1.1.0-beta.1 范围

邮箱和 QQ 按新的兼容功能目标准备发布，功能核验仍绑定此前实际代码提交，版本与文档调整不冒充新增功能核验。Beta.15 保留为历史本地候选；QQ 实际配对获维护者确认，其他真实往返和邮箱体验分别待验收。后续候选与发布状态见 [1.1.0-beta.1 说明](../../releases/1.1.0-beta.1.md)。

## v1.3.0-beta.2 接回伙伴

新增伙伴时仅显示可用的三种接回服务。选中 CyberBoss（服务器版）时显示服务器端适配提示，切换到 RikkaHub 或 Operit 时恢复相应的手机端指引。

本轮核验基线为 `0f80d04e8a5081584259900ac50253ab73b0e5e5`。接回入口、工具和线程恢复等相关回归通过 12 个测试文件共 114 项，合成单聊工具及群聊桥页面已在深浅主题下检查。实际宿主连接、安装和升级体验需单独验收。
