---
{
  "name": "通用自动化",
  "id": "asterium.automations",
  "appliesTo": [
    "api",
    "local_cli",
    "external_adapter"
  ],
  "protocols": [
    "internal",
    "MCP"
  ],
  "permissionBoundary": "Main 持久调度 API／本地伙伴，复用原线程与当前审批，工作区或绑定变化停止执行。管理工具固定本人身份，可信发起会话完整权限下直接保存五类计划变更，其他可写模式仍确认，只读／Plan 禁止修改；自动运行禁止递归管理或持久增删工作区。接回伙伴通过单聊工具管理自己的任务，默认关闭，每次变更均需确认，外部宿主执行尚未接线。",
  "status": "experimental",
  "codeEntries": [
    "src/shared/automations.ts",
    "src/shared/automationTool.ts",
    "src/shared/automationAdapter.ts",
    "src/main/automation/AutomationStore.ts",
    "src/main/automation/AutomationSchedule.ts",
    "src/main/automation/AutomationScheduler.ts",
    "src/main/automation/AutomationService.ts",
    "src/main/automation/AutomationRuntime.ts",
    "src/main/automation/AutomationAgentTools.ts",
    "src/main/runtime/ExternalPartnerTools.ts",
    "tools/external-partner/asterium-partner-tools.cjs",
    "src/main/automation/AutomationConfirmations.ts",
    "src/main/automation/automationAdapterSdk.ts",
    "src/renderer/components/settings/AutomationsView.tsx",
    "src/renderer/components/settings/AutomationConfirmationDialog.tsx",
    "src/renderer/components/layout/WorkspaceShortcuts.tsx",
    "src/main/agentIpc.ts",
    "src/main/automation/AutomationTargetPolicy.ts",
    "src/main/automation/AutomationExecutionBridge.ts",
    "src/main/runtime/RuntimeRunHooks.ts",
    "src/main/mail/MailBriefingRuntime.ts",
    "src/main/mail/MailJobStore.ts",
    "src/main/mail/MailService.ts",
    "src/main/qq/createQQIntegration.ts",
    "src/main/runtime/DelegationConversationRuntime.ts",
    "src/main/conversation/ConversationWorkspaceService.ts"
  ],
  "tests": [
    "tests/unit/automation.test.ts",
    "tests/unit/automationRuntime.test.ts",
    "tests/unit/automationAgentTools.test.ts",
    "tests/unit/externalPartnerTools.test.ts",
    "tests/unit/automationConfirmations.test.ts",
    "tests/unit/automationAdapter.test.ts",
    "tests/unit/automationReducer.test.ts",
    "tests/automation-adapter-acceptance.mjs",
    "tests/renderer/AutomationsView.test.tsx",
    "tests/renderer/AutomationConfirmationDialog.test.tsx",
    "tests/renderer/WorkspaceShortcuts.test.tsx",
    "tests/studio-browser-smoke.mjs",
    "tests/unit/runtimeEnvironment.test.ts",
    "tests/unit/automationIpc.test.ts",
    "tests/unit/runInteractionIpc.test.ts",
    "tests/unit/mail.test.ts",
    "tests/unit/mailTransport.test.ts",
    "tests/unit/conversationWorkspaceService.test.ts",
    "tests/unit/qqRuntime.test.ts"
  ],
  "docs": [
    "docs/release-status.md",
    "docs/automation-adapter-contract.md",
    "docs/automations-user-guide.md",
    "docs/data-isolation.md",
    "docs/development-data-isolation-s1.md",
    "docs/automatic-test-isolation.md",
    "docs/development-data-isolation-progress.md",
    "docs/development-data-isolation-s5.md",
    "docs/agent-ipc-final-service-extraction.md",
    "docs/agent-ipc-final-service-granularity.md",
    "docs/agent-ipc-final-service-verification-20261124.md",
    "docs/mail-connections.md",
    "docs/mail-implementation.md",
    "docs/conversation-workspace-and-memory-details.md",
    "docs/releases/1.2.0-beta.1.md"
  ],
  "lastVerifiedCommit": "0f80d04e8a5081584259900ac50253ab73b0e5e5"
}
---

## 当前源码核验：2026-11-02 S5

本条绑定已存在的代码提交 `89a6c2dfd803b470690f1a2993d8ba729e981dca`；本次为纯文档核验，不使用自身或未来提交号。非日常启动默认不恢复计划调度，writer availability 也不自动触发扫描；同一启动选择约束日记、记忆兜底及伙伴同步后的项目自动派发。明确开启后台恢复时使用当前环境存储；日常行为及管理／执行权限不增加。

本轮最终完整离线回归为 213 文件／1672 通过／2 既有 TODO；另有真实 Electron 窄范围并行、renderer-only 及 mock 合同检查。没有新产品候选、安装升级、真实 API／CLI 会员服务或外部宿主人工验收。详见 [S5 审计](../../development-data-isolation-s5.md)。

## 历史阶段记录

通用自动化的当前代码入口、测试和权限边界见以上元数据。

外部宿主定时派发仍需独立 Adapter 与真实联调。

本条绑定本仓库首笔代码基线 `39122d3a15ba44f14568d6826b7dc5b590266cea`，已核对所列代码、测试和文档在该提交中存在。此绑定说明实现来源，不继承旧开发仓库、旧候选包或旧测试电脑的验收归属。

维护者已确认发布副本首次启动为空白。最终提交的完整自动检查、安装器构建及后续普通账户安装验收分别记录于独立候选报告；源码核验或模拟结果不代表真实 API、外部宿主或普通账户安装通过。

## 2026-11-02 S1 未提交源码增量

本轮源码非日常启动默认不启动计划调度，也不由 writer availability 事件触发自动扫描；日记、记忆兜底及同步伙伴后的项目自动派发同样不自动恢复。显式启动开关可启用本次后台恢复，日常行为不变；管理及执行权限没有增加。

lastVerifiedCommit 保留原已提交基线，不代表本轮未提交实现已绑定。仅完成启动隔离与最小并行核验，不继承旧候选验收；结果与后续停点见 [S1 记录](../../development-data-isolation-s1.md)。

最终业务辅助逻辑收尾的源码与合成回归核验绑定 `4ed57df4cab29444a48ad9f8b128e1dbc0ad5045`。模块归属与颗粒度审查见新增文档；既有工具、权限、协议和界面行为保持不变。该核验不扩展真实服务验收范围。


## 邮箱接入源码增量（2026-12-14，本地已提交，未发布）

当前邮箱任务分支新增 QQ／163 只读查询、单聊伙伴授权和托管邮件提醒。Codex 仅在新线程注册新增查询工具，旧线程可通过程序预取接收提醒；Claude Code 与直连伙伴沿用现有注册路径。Antigravity、接回伙伴、群聊和工作室不开放邮箱工具。每个邮箱独立设置提醒，一位伙伴负责定时提醒，其他获授权伙伴仍可按需查信；选择接收对话和时间后保存即生效，页面告知相应模型额度。未授权伙伴时不查信或提醒，不改变原生登录、线程与权限规则。本轮新增能力已核验并绑定已存在的代码提交 `710d4d0cd01a949a29d9aa51e0aec39399f85f54`；真实邮箱、伙伴主动提醒和安装包仍分别待验收，不沿用此前候选的结论。模块、合成验证与待真实验收项见 [邮箱实施记录](../../mail-implementation.md) 和 [邮箱使用说明](../../mail-connections.md)。

## 2026-12-18 对话目录与记忆详情

单聊目标的工作区签名包含对应对话的目录选择，QQ、邮件提醒、自动化及委派续接复用该校验。更换目录使旧目标等待重新确认，不重新生成 QQ 凭据，不把旧排队任务转到新目录执行；未改变目录的既有目标保留原有签名语义。

本轮绑定上方已存在且完成自动检查的代码提交。341 个测试文件、2416 项测试通过，保留既有 2 项待办；独立 Electron 的 Main／Preload／界面及重启恢复通过，深浅主题与三种窗口尺寸使用合成资料验证。真实原生账号、模型与安装包未在本轮验收；未打包、未推送、未发布。范围见[本轮说明](../../conversation-workspace-and-memory-details.md)。

## v1.3.0-beta.2 接回伙伴

接回伙伴使用单聊工具管理自己的自动化，需启用管理开关并更新宿主工具。每次变更仍需在桌面确认。定时执行仍需宿主支持。

本轮核验基线为 `0f80d04e8a5081584259900ac50253ab73b0e5e5`。接回入口、工具和线程恢复等相关回归通过 12 个测试文件共 114 项，合成单聊工具及群聊桥页面已在深浅主题下检查。实际宿主连接、安装和升级体验需单独验收。
