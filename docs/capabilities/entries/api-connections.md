---
{
  "name": "共享 API 连接与模型配置",
  "id": "asterium.api-connections",
  "appliesTo": [
    "api"
  ],
  "protocols": [
    "chat_completions",
    "responses",
    "anthropic_messages",
    "gemini"
  ],
  "permissionBoundary": "Main 管理凭据引用及配置；共享引用保护不改变伙伴工具权限或群成员资格。",
  "status": "experimental",
  "codeEntries": [
    "src/main/api/ApiConnectionStore.ts",
    "src/renderer/components/settings/ApiPartnerConnectionFields.tsx",
    "src/renderer/components/settings/apiPartnerConnection.ts",
    "src/renderer/components/ui/PartnerQuickCard.tsx",
    "src/shared/apiPresets.ts",
    "src/main/api/listApiSiteModels.ts",
    "src/shared/apiConnections.ts",
    "src/main/agentIpc.ts",
    "src/main/api/ApiRuntimeConfiguration.ts",
    "src/main/adapters/DeepSeekProviderAdapter.ts",
    "src/renderer/pages/SettingsPage.tsx",
    "src/main/oauth/ChatGptOAuthService.ts",
    "src/main/oauth/ChatGptOAuthStore.ts",
    "src/main/oauth/OAuthLoopback.ts",
    "src/main/oauth/chatGptOidc.ts",
    "src/main/ipc/chatGptOAuthIpc.ts",
    "src/renderer/components/settings/ChatGptOAuthPanel.tsx",
    "src/renderer/app/partnerConnectionPresentation.ts"
  ],
  "tests": [
    "tests/unit/apiConnectionStore.test.ts",
    "tests/renderer/ApiConnectionsSettings.test.tsx",
    "tests/renderer/PartnerQuickCard.test.tsx",
    "tests/renderer/PartnerQuickSave.test.tsx",
    "tests/unit/apiSiteModels.test.ts",
    "tests/unit/desktopIpc.test.ts",
    "tests/api-providers-acceptance.mjs",
    "tests/unit/runInteractionIpc.test.ts",
    "tests/unit/apiAgentRuntime.test.ts",
    "tests/renderer/SettingsPage.test.tsx",
    "tests/renderer/AgentChatFlows.test.tsx",
    "tests/unit/chatGptOAuth.test.ts",
    "tests/unit/chatGptOAuthIpc.test.ts",
    "tests/chatgpt-oauth-electron.mjs"
  ],
  "docs": [
    "docs/release-status.md",
    "docs/api-connections-guide.md",
    "docs/agent-ipc-final-service-extraction.md",
    "docs/agent-ipc-final-service-granularity.md",
    "docs/agent-ipc-final-service-verification-20261124.md",
    "docs/chatgpt-oauth.md"
  ],
  "lastVerifiedCommit": "50a114b778aadaae4e1620d69f8664afc85ebdec"
}
---

共享 API 连接与模型配置的当前代码入口、测试和权限边界见以上元数据。

真实模型、外部宿主及操作系统集成须以各自实际验收结果为准。

本条绑定本仓库首笔代码基线 `39122d3a15ba44f14568d6826b7dc5b590266cea`，已核对所列代码、测试和文档在该提交中存在。此绑定说明实现来源，不继承旧开发仓库、旧候选包或旧测试电脑的验收归属。

维护者已确认发布副本首次启动为空白。最终提交的完整自动检查、安装器构建及后续普通账户安装验收分别记录于独立候选报告；源码核验或模拟结果不代表真实 API、外部宿主或普通账户安装通过。

## 图片默认值修复

新建 API 模型及快速切换到新模型时，图片输入默认开启；已保存模型的明确开关值保持不变，旧 DeepSeek 适配器继续关闭图片。新增创建默认函数位于 src/shared/apiConnections.ts，两个入口为 apiPartnerConnection.ts 和 PartnerQuickCard.tsx；schema 对旧配置缺省字段仍保留原行为，不自动开启旧连接，不改凭据或用户资料。模拟 UI/存储/请求测试与真实服务验收区分记录。代码基线在提交存在后以纯文档核验绑定，不把开发版反馈当作新安装包验收。

本纯文档核验绑定已存在代码提交 `a2c23abe4e2462e5a32660c56c875026f2164e45`。代码/测试字节与此前通过 209 文件、1636 项全套测试和 95 项专项的工作区一致，实际打包结果另记新 r4 收据；未读取维护者 Key 或把用户开发版反馈写成安装包通过。其他协议、工具权限及凭据处理未改。

最终业务辅助逻辑收尾的源码与合成回归核验绑定 `4ed57df4cab29444a48ad9f8b128e1dbc0ad5045`。模块归属与颗粒度审查见新增文档；既有工具、权限、协议和界面行为保持不变。该核验不扩展真实服务验收范围。

## 内置 DeepSeek 聊天图片

内置 DeepSeek 新模型默认开启「启用聊天图片输入」，已有模型使用保存的开关值。启用后以 Chat Completions 的 `image_url` 内容块发送合规图片，由 API 服务端决定模型能否处理。基线 `eeb3575ef13bdabcb638ba51563f6f2d3eba65a7` 通过类型检查及 112 项专项回归，覆盖默认值、配置保存、流式与非流式的合成请求。真实模型识图仍需单独验收。

高级模型设置提供温度滑条。未配置或点击「恢复默认」后，保存时不指定温度，使用站点模型的默认值。打开已有配置时保留保存的数值。

右侧连接和高级设置在空间足够时按两列显示，模型 JSON 编辑框通栏。工具、图片与压缩选项采用开关控件，沿用各自的保存值和默认值。

API 伙伴左侧每行显示两张站点卡片，右侧配置 Key 和模型。点击卡片下方的「自定义链接」可在右栏添加站点，保存后接在现有卡片后面。选择已有站点时使用保存的凭据引用，点击「更换 Key」才展开输入框。

## ChatGPT OAuth

OAuth 分组新增 ChatGPT 官方授权入口；支持隔离账号注册、取消、重新授权、退出以及读取账号模型目录。令牌只在主进程的独立加密命名空间保存，API 配置保存账号引用，不能通过普通凭据接口读取或覆盖。请求限定官方地址，复用 API 伙伴编排和权限；OAuth 请求参数独立适配，原 API Key 行为保持不变。设计与当前验收边界见[OAuth 接入](../../chatgpt-oauth.md)。2026-12-06 独立实例完成本账号官方授权、8 个模型列表、保存伙伴与一次真实文字回复；未把该结果扩大为图片、工具、长期续期、所有模型或安装包验收通过。

本轮纯文档核验绑定已存在代码提交 `50a114b778aadaae4e1620d69f8664afc85ebdec`。OAuth、模型选择、公开 Runtime 及相关页面的专项测试、类型检查与隐私扫描已完成，具体真实连接与性能边界见对应文档。完整回归、安装包构建及安装验收分别以本轮候选收据和用户反馈为准。
