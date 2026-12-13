---
{
  "name": "API 伙伴 MCP、Skills 与网络工具",
  "id": "asterium.api-extensions",
  "appliesTo": [
    "api"
  ],
  "protocols": [
    "mcp",
    "internal"
  ],
  "permissionBoundary": "沿用伙伴绑定/信任/审批和工作区真源；仅向目标进程提供其明确配置的凭据，不记录秘密。默认/Full Native 无隔离；可选本地沙箱实验中，管理 stdio 须独立目录 grant；HTTP 远端内部行为不受隔离。",
  "status": "stable",
  "codeEntries": [
    "src/main/api/extensions/ApiMcpSession.ts",
    "src/main/api/extensions/ApiSkillSession.ts",
    "src/main/api/extensions/McpConnectionManager.ts",
    "src/main/api/extensions/ExtensionLaunchBackend.ts",
    "src/main/execution/ExecutionGateway.ts",
    "src/main/execution/ExecutionPermissions.ts",
    "src/main/api/ApiWebTools.ts",
    "src/main/api/ApiToolRegistry.ts",
    "src/renderer/components/chat/toolPresentation.ts",
    "src/main/execution/ExecutionBackendRouter.ts",
    "src/main/execution/WindowsSandboxProcess.ts",
    "src/main/execution/SandboxExtensionLaunchBackend.ts",
    "src/main/execution/sandboxSkillPowerShell.ts",
    "src/main/execution/SandboxMcpTransport.ts",
    "src/main/api/extensions/McpManagementWorkspace.ts",
    "src/shared/apiExtensions.ts",
    "src/main/studio/GroupQueryService.ts",
    "src/shared/groupQuery.ts",
    "src/main/runtime/RuntimeToolBindings.ts"
  ],
  "tests": [
    "tests/unit/apiMcpRuntime.test.ts",
    "tests/unit/apiSkills.test.ts",
    "tests/unit/apiSkillScripts.test.ts",
    "tests/unit/mcpConnectionManager.test.ts",
    "tests/unit/executionGateway.test.ts",
    "tests/unit/executionPermissions.test.ts",
    "tests/unit/apiWebTools.test.ts",
    "tests/unit/apiToolRegistry.test.ts",
    "tests/renderer/TurnTimelinePresentation.test.tsx",
    "tests/unit/sandboxSkill.test.ts",
    "tests/unit/sandboxSkillPowerShell.test.ts",
    "tests/unit/skillOnlyFixture.test.mjs",
    "tests/unit/sandboxMcpTransport.test.ts",
    "tests/unit/mcpManagementWorkspace.test.ts",
    "tests/unit/executionBackendRouter.test.ts",
    "tests/renderer/McpSettingsView.test.tsx",
    "tests/api-mcp-connection-smoke.mjs",
    "tests/unit/groupBridge.test.ts",
    "tests/unit/apiAgentTools.test.ts"
  ],
  "docs": [
    "docs/release-status.md",
    "docs/capabilities/schema.md",
    "docs/native-command-approval.md",
    "docs/group-bridge.md",
    "docs/group-bridge-host-adapter.md",
    "docs/group-bridge-validation.md",
    "docs/group-bridge-validation-round2.md"
  ],
  "lastVerifiedCommit": "49fedff7dfd600f0bd452aca3b82648fcb85973e"
}
---

API 伙伴 MCP、Skills 与网络工具的当前代码入口、测试和权限边界见以上元数据。

在「设置 → 伙伴能力中心」里，通过 MCP 和 Skills 卡片打开相应配置。「网络配置」展示 Brave Search（官方 API，需要 Key）、DuckDuckGo Lite（公开搜索页面）和 Bing RSS（公开 RSS 搜索）。星丛在配置 Brave Key 后优先使用 Brave，然后按 DuckDuckGo Lite、Bing RSS 的顺序回退。

「网络配置 → 百度搜索」提供千帆 MCP 模板。从 [百度千帆控制台的配置说明](https://aca.bce.baidu.com/doc/qianfan/s/nmweljpt3) 获取搜索工具的 Streamable HTTP 地址。在模板中填写该地址和千帆 API Key，星丛在连接时生成 `Authorization` 请求头。保存后可测试连接，再为所需的 API 伙伴绑定。已配置的百度服务在 MCP 卡片中管理。

Skill 与 MCP stdio 沙箱为实验能力；远端 HTTP MCP 内部行为不由本地沙箱隔离。

本条绑定本仓库首笔代码基线 `39122d3a15ba44f14568d6826b7dc5b590266cea`，已核对所列代码、测试和文档在该提交中存在。此绑定说明实现来源，不继承旧开发仓库、旧候选包或旧测试电脑的验收归属。

维护者已确认发布副本首次启动为空白。最终提交的完整自动检查、安装器构建及后续普通账户安装验收分别记录于独立候选报告；源码核验或模拟结果不代表真实 API、外部宿主或普通账户安装通过。

## 2026-12-13 群聊通用接入开发增量

本地 Codex、Claude Code 和直连伙伴在既有工具注册机制内增加 asterium_list_rooms、asterium_read_history，只能查询自己加入的群聊，不开放私聊，也不自动确认处理位置。Codex 既有原生线程不强制重建补工具；Antigravity 未额外扩展群聊适配器。

使用与边界见[群聊接入说明](../../group-bridge.md)，宿主接线见[适配契约](../../group-bridge-host-adapter.md)。本轮代码与核验绑定见下方，实际宿主验收边界单独记录。自动检查、模拟宿主和实际宿主结果分别记录；本轮不操作服务器。

## Beta.13 代码核验

本条更新绑定已存在代码提交 `49fedff7dfd600f0bd452aca3b82648fcb85973e`，已核对实现、权限边界与相关测试。代码提交后 42 项相关回归和类型检查通过；同一实现的全套离线回归为 327 文件、2333 项通过、2 项既有 TODO。真实独立宿主的模型查询、PASS、邀请、停止和线程隔离见[第二轮验收记录](../../group-bridge-validation-round2.md)；合法邀请的受邀方为合成宿主，审批往返仍待测。冻结候选的完整检查、安装器与用户安装验收分别记录，不继承旧安装包的验收归属。
