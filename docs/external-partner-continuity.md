# 接回伙伴连续使用与宿主适配 v1

本轮桌面实现使用合成宿主及独立资料验收。源码、宿主安装、真实联调、候选安装验收分别记录。以下新增接口需要宿主实现；宿主已部署不代表真实往返已全部验证，不能仅更新桌面就宣称两端全部接通。

## 单聊工具的线程跟随

凭据长期绑定伙伴及一个星丛主对话，threadId 保留为签发快照；调用时使用该主对话已保存的 sessionId 与宿主当前线程的一致结果。现有有效手动凭据不重新签发。归属错误、撤销、删除、归档、停用仍拒绝。

上传期间换线程则停止当次写入，待同步后使用同一 Key 手动重试，不重跑用户任务。最终登记前在权限协调区复查凭据，按冻结线程写入历史。delegate_tasks 保留原来的用户轮次、只读要求及结果查询规则。

本轮采用最小方案，不做原生任务来源追踪。换线程前启动、换线程后才提交的文件可以进入同一个主对话，不自动作为新线程模型输入。去重沿用原生线程及请求标识的原语义，不承诺跨线程重试只出现一张卡。授权文件目录、20 MiB 上限与预览不变。

## 首次配对及补配

新增 CyberBoss 接回伙伴时可选择保存后连接单聊工具：先保存伙伴及主对话，再配对；不创建、更换或恢复其他原生线程，不调用模型。管理页可以连接、重试、断开及进入手动配置。失败保留已保存伙伴与普通聊天。

主进程只接收伙伴 ID，从已有连接取得宿主地址与登录凭据；不接受 Renderer 提供任意宿主或回调地址。Origin 来自已保存且运行中的单聊工具服务。私网服务未配置时明确提示，不自动修改 Tailscale 或防火墙。

external-partner-pairings.v1.json 只保存服务标识、状态和凭据引用，Token 使用既有系统加密凭据库，不回传界面或进入人设、记忆、资料包。失败保留同一配对重试，不占用其他桌面实例已配对的宿主。

### 宿主接口

接口挂在现有 Cookie 会话认证及 Origin 校验之后；限制请求体 16 KiB，不记录请求体、Cookie、Token。使用交付模块 partner-tools-host.cjs，不另开公网监听，不执行 Shell。

| 方法 | 路径 | 行为 |
| --- | --- | --- |
| GET | /api/asterium/partner-tools | 返回 version=1、pairingSupported=true、fileRootConfigured，可选 pairingId、requiresToolReload；不返回密钥或文件目录 |
| POST | 同上 | 接收 version、pairingId、origin、token；登记工具后返回相同 pairingId |
| DELETE | /api/asterium/partner-tools/{pairingId} | 仅清理完全匹配的配对 |

宿主维护者构造 PartnerToolsHost，明确设置 configFile、fileRoot、registerTools、unregisterTools。文件目录不由桌面请求扩大。registerTools 接收固定 Node MCP 配置，接入宿主原有登记及安全重载逻辑；不能替换主代理或切线程。确实完成重载才返回 requiresToolReload=false，否则桌面显示待重载。

配套 asterium-partner-tools.cjs 支持 ASTERIUM_PARTNER_TOOLS_CONFIG 指向宿主私有 JSON；一次文件调用内冻结配置。原手动环境变量配置继续有效。参考模块拒绝不同 pairingId 的无提示覆盖。

## 日常查群：复用新桥授权

保留已接好的群任务动态查询，不删除其活动 job 校验。日常线程登记配套 asterium-group-query.cjs，提供 asterium_list_rooms 与 asterium_read_history，调用：

- GET /group-bridge/v1/query/rooms
- POST /group-bridge/v1/query/history

沿用同一新桥 Connection ID/Key、授权群和成员代次；不依赖 hello 或实例 ID，不创建消费者，不领取任务、不发言、不推进历史游标。限速、并发、归档、撤销及内容分块限制保持。查询不开放私聊。

查询进程使用 ASTERIUM_GROUP_BRIDGE_CONFIG 指向现有新桥私有 JSON，或沿用 CYBERBOSS_ASTERIUM_GROUP_BRIDGE_URL、CONNECTION_ID、KEY_FILE 环境变量。不生成第二份群聊凭据。宿主将原 asterium-group MCP 登记改为启动此新脚本，确认迁移成功后清理旧 Token；不为了补工具重建原生线程。

## 启动、断联与恢复

旧实现可能在伙伴目录装载前把有效 Key 误判为鉴权失败。现在有效凭据遇到目录未初始化，返回 HTTP 503 / GROUP_BRIDGE_PARTNERS_NOT_READY，连接器按原退避重试；错误、重置和撤销 Key 继续返回 401 并停止。不能把鉴权失败全部改为无限重试。

群聊等待提示仅在当前轮次等领取时，每 15 秒读取一次内存连接 DTO，不读取全群历史，不因焦点刷新。配置已保存不等于已握手，离线会明确显示消息排队。

宿主新增受原会话认证保护的控制接口：

| 方法 | 路径 | 行为 |
| --- | --- | --- |
| GET | /api/asterium/group-bridge?connectionId=ID | 返回 version=1、connectionId、state |
| POST | 同上 | body 为 action=reconnect、connectionId；只恢复完全匹配的连接 |

使用 group-bridge-host-control.cjs，传入 connectionId 和 createConnector。保留原 host.run、host.recover、stateFile 与群线程映射，把 onStatus 接到参考 Connector。已运行时重复恢复不打断任务；鉴权失败停止后需显式恢复。恢复可能继续领取排队消息，桌面操作会先确认，不重跑已接受任务。

此模块接管原有的唯一连接器启动位置；不能同时保留旧 connector.run() 启动循环，以免形成两个消费者。

## 迁移边界

参考 Connector 和四个 CJS 模块随 npm run build:group-bridge 输出，许可证一并交付。宿主负责挂载接口、登记查询 MCP、安全重载，以及把生命周期模块接入已有原生队列；不能只复制文件就宣称支持自动配对。

真实迁移通过前保留折叠兼容区和手动配置，不擅自删除服务器原配置。之后清理旧群聊发言及 Wake 登记。旧 MCP 中的自动化管理仍须保留独立安排；共用服务继续承载 /partner-tools 文件和委派，不能整项关闭。

不增加接回伙伴第二个主窗口，不改变本地 Codex、Claude Code、Antigravity、直连执行、原生登录/权限、QQ 或邮箱。当前以 v1.3.0-beta.1 准备本地候选安装包，真实宿主往返及用户安装验收仍分别待测；不自动部署服务器或推送 GitHub。
