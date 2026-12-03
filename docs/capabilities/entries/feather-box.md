---
{
  "name": "片羽匣",
  "id": "asterium.feather-box",
  "appliesTo": ["api", "local_cli", "existing_thread"],
  "protocols": ["internal"],
  "permissionBoundary": "仅桌面用户可在受信任的主窗口通过固定 IPC 管理当前应用资料中的收藏和标注。",
  "status": "experimental",
  "codeEntries": [
    "src/shared/featherBox.ts",
    "src/main/featherBox/FeatherBoxStore.ts",
    "src/main/ipc/featherBoxIpc.ts",
    "src/preload/preload.ts",
    "src/renderer/components/featherBox/FeatherBox.tsx",
    "src/renderer/pages/ChatPage.tsx"
  ],
  "tests": [
    "tests/unit/featherBox.test.ts",
    "tests/feather-box-browser.mjs",
    "tests/single-chat-history-electron.mjs"
  ],
  "docs": ["README.md"],
  "lastVerifiedCommit": "12c0675e45f393c6406483477e00a83158be91da"
}
---

桌面用户可在单聊中保存整条正文或选中文字，通过右栏「伙伴日记本」下方的入口打开阅读窗。纸笺列表和分类栏支持滚动，滚动条隐藏。列表正文固定预览一行，超出时显示省略号，点开后可按原段落阅读全文，并可确认移除收藏及其标注。

收藏使用当前应用资料目录的 `AsteriumData/feather-box.v1.json` 保存文字快照、说话人标识和收藏时间。同一说话人的相同正文只保存一次，最新收藏排在最上面。头像读取当前星丛资料，旧版纯文字收藏保留原内容并使用羽毛占位，缺失的收藏时间留空。

可按说话人或分类筛选、创建或重命名收藏夹、调整纸笺分类。左栏搜索当前列表的正文、说话人和标注。用户可写、改或清空标注，标注仅在桌面片羽匣内显示。收藏和标注独立于会话历史及伙伴记忆，由受信任的主窗口通过固定的 `featherBoxList`、`featherBoxAdd`、`featherBoxCategorize`、`featherBoxUpdateNote` 和 `featherBoxRemoveEntry` IPC 访问。

代码基线已通过片羽匣浏览器、IPC 合同与存储专项检查。隔离 Electron 验证收藏和标注在进程强制退出后仍可恢复。测试使用合成资料。
