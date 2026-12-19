---
{
  "name": "群聊连接与接回伙伴单聊工具",
  "id": "asterium.studio-mcp",
  "appliesTo": [
    "existing_thread",
    "external_mcp"
  ],
  "protocols": [
    "mcp"
  ],
  "permissionBoundary": "群聊按连接、授权群和成员代次校验。单聊工具绑定伙伴与主对话，自动化管理需单独开启，每次变更需确认。",
  "status": "stable",
  "codeEntries": [
    "src/main/studio/GroupQueryService.ts",
    "src/main/automation/AutomationAgentTools.ts",
    "tools/external-partner/asterium-partner-tools.cjs",
    "src/main/studio/StudioMcpHost.ts",
    "src/main/studio/StudioMcpAccessStore.ts",
    "src/main/agentIpc.ts",
    "src/renderer/components/settings/StudioMcpSettings.tsx",
    "src/main/studio/GroupBridgeAccessStore.ts",
    "src/main/studio/GroupBridgeHost.ts",
    "src/main/studio/GroupBridgeService.ts",
    "src/main/studio/GroupBridgeJobStore.ts",
    "src/main/studio/GroupBridgeConnector.ts",
    "src/main/ipc/groupBridgeIpc.ts",
    "src/renderer/components/settings/GroupBridgeSettings.tsx",
    "src/renderer/components/settings/StudioMcpCredentials.tsx",
    "src/renderer/components/settings/ConnectionActionConfirmation.tsx",
    "src/renderer/components/settings/CapabilityConfigurationDetail.tsx",
    "src/renderer/components/settings/PartnerCapabilitiesView.tsx",
    "src/main/runtime/ExternalPartnerTools.ts",
    "src/main/runtime/ExternalPartnerPairingService.ts",
    "src/main/ipc/partnerToolsIpc.ts",
    "src/main/adapters/CyberBossBridgeClient.ts",
    "src/renderer/components/settings/PartnerToolsPairing.tsx",
    "src/renderer/components/studio/useGroupBridgeConnectionLabel.ts",
    "tools/external-partner/asterium-group-query.cjs",
    "tools/external-partner/partner-tools-host.cjs",
    "tools/external-partner/group-bridge-host-control.cjs"
  ],
  "tests": [
    "tests/unit/studioMcp.test.ts",
    "tests/renderer/StudioMcpSettings.test.tsx",
    "tests/unit/studioExternalRoom.test.ts",
    "tests/unit/runtimeEnvironment.test.ts",
    "tests/unit/groupBridge.test.ts",
    "tests/renderer/GroupBridgeSettings.test.tsx",
    "tests/group-bridge-electron-worker.mjs",
    "tests/group-bridge-browser.mjs",
    "tests/unit/externalPartnerTools.test.ts",
    "tests/unit/externalPartnerPairing.test.ts",
    "tests/renderer/PartnerToolsPairing.test.tsx",
    "tests/external-partner-tools-browser.mjs"
  ],
  "docs": [
    "docs/capabilities/schema.md",
    "docs/studio-attachments.md",
    "docs/data-isolation.md",
    "docs/development-data-isolation-s1.md",
    "docs/automatic-test-isolation.md",
    "docs/development-data-isolation-progress.md",
    "docs/development-data-isolation-s5.md",
    "docs/group-bridge.md",
    "docs/group-bridge-host-adapter.md",
    "docs/group-bridge-validation.md",
    "docs/group-bridge-validation-round2.md",
    "docs/group-connection-ui.md",
    "docs/external-partner-continuity.md",
    "docs/external-partner-tools.md",
    "docs/releases/1.3.0-beta.1.md",
    "docs/releases/1.3.0-beta.2.md"
  ],
  "lastVerifiedCommit": "0f80d04e8a5081584259900ac50253ab73b0e5e5"
}
---

## 当前工作区的接回伙伴工具

群聊收发只使用群聊桥，群列表与公开历史复用这份连接。已移除旧群聊 MCP、Wake、旧凭据签发和回切入口。未授权的群不能通过单聊凭据查询或发言。单聊工具继续支持文件交付和委派，新增同一凭据下的自动化管理。伙伴只能管理自己的任务，每次修改在确认后重新核对凭据、当前线程及开关。外部定时执行能力保持原限制。

本次工作区增量尚未绑定代码提交。下方为历史阶段记录，历史入口不再适用。使用方法见[单聊工具](../../external-partner-tools.md)和[群聊连接](../../group-bridge.md)。

## 2026-11-02 S5 核验

本条绑定已存在的代码提交 `89a6c2dfd803b470690f1a2993d8ba729e981dca`；本次为纯文档核验，不使用自身或未来提交号。新资料的 MCP 默认端口按环境区分，自动测试允许端口 0 并在状态中返回实际监听端口；已有配置保留，端口冲突明确失败。非日常启动默认不恢复监听，明确开启后台恢复或手动配置仍沿用既有权限。伙伴凭据、成员资格及撤销边界未放宽。

本轮最终完整离线回归为 213 文件／1672 通过／2 既有 TODO；另有真实 Electron 窄范围并行、renderer-only 及 mock 合同检查。没有新产品候选、安装升级、真实 API／CLI 会员服务或外部宿主人工验收。详见 [S5 审计](../../development-data-isolation-s5.md)。

## 凭据复制

在 MCP 管理页生成接入凭据后，可以复制到系统剪贴板。写入完成后才显示「已复制」，失败后可用同一份凭据重试。隐藏或离开页面后，这次生成的凭据无法再次复制。自动测试使用合成凭据覆盖复制完成、失败重试及隐藏。

## 接回伙伴单聊工具（当前工作区）

在已有 MCP 设置中可以为一个接回伙伴生成单聊工具凭据，固定绑定伙伴与星丛主对话；调用时核对该对话已同步的原生线程，正常换线程无需重发凭据。此凭据沿用现有的私网监听和撤销机制，作用域限于单聊工具。文件交付登记原始字节，沿用文件卡及预览。文字委派使用发起单聊中的用户消息和现有任务卡，接收者为可用本机或 API 伙伴，访问模式为只读。伙伴持任务号主动查结果。设置与调用见[单聊工具](../../external-partner-tools.md)。

## 历史阶段记录

以下为旧版接入的核验历史。

真实模型、外部宿主及操作系统集成须以各自实际验收结果为准。

首次核验曾绑定本仓库首笔代码基线 `39122d3a15ba44f14568d6826b7dc5b590266cea`，已核对所列代码、测试和文档在该提交中存在。此绑定说明实现来源，不继承旧开发仓库、旧候选包或旧测试电脑的验收归属。

维护者已确认发布副本首次启动为空白。最终提交的完整自动检查、安装器构建及后续普通账户安装验收分别记录于独立候选报告；源码核验或模拟结果不代表真实 API、外部宿主或普通账户安装通过。


## 首版补齐阶段

公开历史 DTO 新增可选附件元数据，只白名单输出 id、name、mediaType、sizeBytes；即使内部账本额外带有字段，也不输出源路径或文件内容。没有新增附件传输工具，外部伙伴仍须另行共享文件。自动测试验证元数据与路径排除，原有凭据、成员代次、撤销和历史回执边界不变；不表示真实外部宿主接入完成。

当前 lastVerifiedCommit 绑定已存在代码提交 `a4a5ace1446b0a2601099cae337c21fbb56a8fb8`，之前的真实来源 `39122d3a15ba44f14568d6826b7dc5b590266cea` 仍在历史中保留。全套检查及新包验收结果另见独立候选报告；不继承旧候选验收归属。

## 2026-11-02 S1 未提交源码增量

本轮源码按启动环境选择新资料的 MCP 默认端口：日常 17361、开发 17362、验收显式指定、自动测试允许 0 并返回系统实际分配端口。已有配置保留，冲突明确失败。非日常默认不恢复监听，手动配置仍沿用既有权限；后台恢复须在启动时显式开启。

lastVerifiedCommit 保留原已提交基线，不代表本轮未提交实现已绑定。仅完成启动隔离与最小并行核验，不继承旧候选验收；结果与后续停点见 [S1 记录](../../development-data-isolation-s1.md)。

## 2026-12-13 群聊通用接入开发增量

新增独立群聊消息桥，默认关闭且只监听本机；独立 ID/Key、成员代次和授权群校验。每群独立原生线程，结果单入口幂等回写；该阶段旧 MCP/Wake 仍保留，单聊文件交付不迁移。停止或撤销不自动切回旧接法。

使用与边界见[群聊接入说明](../../group-bridge.md)，宿主接线见[适配契约](../../group-bridge-host-adapter.md)。本轮代码与核验绑定见下方，实际宿主验收边界单独记录。自动检查、模拟宿主和实际宿主结果分别记录；本轮不操作服务器。

## Beta.13 代码核验

本条更新绑定已存在代码提交 `49fedff7dfd600f0bd452aca3b82648fcb85973e`，已核对实现、权限边界与相关测试。代码提交后 42 项相关回归和类型检查通过；同一实现的全套离线回归为 327 文件、2333 项通过、2 项既有 TODO。真实独立宿主的模型查询、PASS、邀请、停止和线程隔离见[第二轮验收记录](../../group-bridge-validation-round2.md)；合法邀请的受邀方为合成宿主，审批往返仍待测。冻结候选的完整检查、安装器与用户安装验收分别记录，不继承旧安装包的验收归属。

## 接入界面修正（Beta.14）

群聊接入与单聊工具分为两个能力卡片及独立详情，按用途隔离凭据列表。共用 MCP 服务使用独立配置页并返回来源入口，保存失败保留草稿，离开时沿用草稿确认。停用服务、重置群聊 Key 和撤销凭据明确提示真实影响并要求确认；不自动恢复已撤销凭据，不修改连接协议、监听、服务器配置或历史绑定。本次界面增量的代码核验见下方，实际检查见[界面修正记录](../../group-connection-ui.md)。

## Beta.1 阶段的连续使用与新桥查询

接回伙伴单聊工具沿用固定伙伴/主对话授权，正常换原生线程后读取两端已确认的一致绑定，不重新生成 Key；文件上传期间切换则停止当次写入。新增保存伙伴后可选自动配对、管理页补配、同新桥 Key 的日常只读查询及显式宿主恢复接口。群聊桥在伙伴目录未初始化时向有效凭据返回可重试状态，错误/撤销凭据仍拒绝。轻量等待状态不读取群聊全文。

实现、宿主接口与退旧条件见[连续使用契约](../../external-partner-continuity.md)。本条核验绑定已存在的代码提交 `2e3df07c336981777986f12bf6ec51e02076024f`，不使用自身或未来提交号。完整离线回归为 352 个文件、2506 项通过及 2 项既有 TODO；版本调整后的相关检查与 68 项定向测试通过。使用合成宿主和隔离界面，不将源码结果算作真实安装或宿主往返验收。该阶段保留旧群聊兼容，后续变化见本文开头。

## Beta.14 界面核验

本条最新绑定已存在代码提交 `b750d939e44f58835af78413c4bd6a21f3498ebf`。提交后类型检查与 4 文件、49 项界面回归通过；已检查浅深色、2560／1200 宽度、凭据用途隔离、服务页返回来源、草稿保留与取消确认。没有修改主进程、Preload、协议、监听或服务器配置。完整冻结源码检查、打包应用、安装器及用户安装验收另行记录，不将上一版候选的安装验收自动归到本次。

## v1.3.0-beta.2 接回伙伴

群聊接入只保留群聊桥，单聊工具单独配置。旧群聊 MCP 和 Wake 已移除。旧凭据不自动转成新群聊授权。详见[升级说明](../../releases/1.3.0-beta.2.md)。

本轮核验基线为 `0f80d04e8a5081584259900ac50253ab73b0e5e5`。接回入口、工具和线程恢复等相关回归通过 12 个测试文件共 114 项，合成单聊工具及群聊桥页面已在深浅主题下检查。实际宿主连接、安装和升级体验需单独验收。
