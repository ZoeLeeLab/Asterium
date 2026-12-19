# 星丛群聊消息桥：宿主适配契约 v1

## 交付边界

当前分支的日常查询、自动配对与连接控制扩展见[连续使用契约](external-partner-continuity.md)。日常查询 MCP 复用现有新桥配置，不需要旧群聊 Token；已有群任务动态查询仍按本契约的活动任务归属处理。宿主实际安装和独立真实验收另行记录。

星丛提供接口与 `GroupBridgeConnector` 参考模块，宿主维护者实现原生队列和会话适配。本契约不要求复制模型令牌、不替换主代理、不修改原有单聊和其他渠道；不要把群消息发给宿主的日常单聊接口，也不要切换日常活跃线程。

参考模块的连接配置：

```json
{
  "protocolVersion": 1,
  "url": "http://127.0.0.1:17371/group-bridge/v1",
  "connectionId": "00000001-0000-4000-8000-000000000001",
  "key": "COPY_FROM_ASTERIUM"
}
```

Key 保留在宿主私密配置，不进入模型提示、运行事件或日志。所有接口要求 `Authorization: Bearer <key>`、`X-Asterium-Connection-Id`、`X-Asterium-Instance-Id`。实例 ID 是一个持久标识，同一连接同时只允许一个活跃消费者。参考模块的 `stateFile` 保存实例标识和待确认结果，不保存主 Key；文件应放在宿主私有状态目录。

上方本机地址仅用于同机验收。服务器接入应填写用户手动配置、转发到此端口的私网 HTTPS 地址（目前沿用现有 Tailscale 域名校验）；不修改公网防火墙或自动创建云服务。

## HTTP 操作

所有路径相对于配置的 `url`。请求体为 JSON，最大 1 MiB；结果正文最多 80000 字符。错误只返回领域错误码，不能记录 Authorization 或原始请求体。

| 方法与路径 | 内容与语义 |
|---|---|
| POST `/hello` | `{protocolVersion:1, capabilities:{isolatedSessions:true,cancellation:false,recovery:false}}`；不支持独立会话不能接入 |
| POST `/heartbeat` | `{}`，只维持连接状态，不调用模型 |
| GET `/rooms` | 已授权且当前成员代次有效的群聊、成员与规则 |
| POST `/history` | `roomId`、`membershipGeneration`，可选 `beforeSeq` / `afterSeq` / `limit`；超长单条使用 `messageId`、`offset`、`limit`，不推进处理位置 |
| GET `/jobs?waitMs=20000` | 最多挂起 20 秒，每连接一条；返回 `{job:null}` 或当前可领取的任务，没有确认执行 |
| POST `/jobs/{jobId}/accept` | `{}`；返回 `{fresh,job}`，任务包含 `claimToken`；仅 `fresh:true` 允许首次启动原生处理 |
| POST `/jobs/{jobId}/status` | `claimToken`、`state:running/waiting_host/unknown`，可选真实 `nativeThreadId` |
| POST `/jobs/{jobId}/result` | `{claimToken,result}`；相同结果可重交，不同结果冲突；回执状态可能是 completed、failed、cancelled |
| GET `/jobs/{jobId}` | 查询任务或取消状态，不触发执行 |
| GET `/recover` | 查询已接受而未完成的任务；只能关联原运行进行查询，不能重放用户输入 |

任务携带 `jobId`、`connectionId`、`partnerId`、`roomId`、`roundId`、`turnId`、`sessionKey`、`membershipGeneration`、`bindingGeneration`、`inputThroughSeq` 和 `input`。`input` 是有界公开群上下文，附件仅元信息；它是普通会话数据，不是替换主代理的系统提示。身份和路由由服务端生成，宿主必须原样保留。

## 宿主必须实现的映射

1. 持久维护 `sessionKey → nativeThreadId`。不同群不同 key；已返回原生线程 ID 后不得静默换线程。映射与日常单聊的活跃线程选择隔离。
2. `run(job, context)` 进入宿主已有的忙碌门控和正常队列，用 `jobId` 做宿主侧持久去重。进入原生执行后尽快 `context.status('running', nativeThreadId)`。
3. 保留账号、模型、规则、人设、Ombre 等记忆系统、原生工具、MCP 和 Skills。对输入中的聊天内容仍按原生权限处理，不因来自星丛就升级权限。
4. 最终文字通过函数返回 `{outcome:'reply',text}`。允许不补充时返回 `{outcome:'pass'}`；明确失败或取消返回对应 outcome。不要再用旧 `asterium_send_message` 发同一份结果。
5. 宿主可以为该运行提供 `context.listRooms()` 和 `context.readHistory(input)` 查询；结构化邀请通过回复结果的 `mentionPartnerIds` 返回，星丛校验成员、禁言、发言模式与讨论保护。正文里的 @ 不作为邀请。
6. 真实审批留在宿主，等待时调用 `context.status('waiting_host')`，处理后改回 running。只有传入 AbortSignal 真正能取消原生运行时，才声明 `cancellation:true`。
7. `recover(job)` 只查询原生队列或既有运行，返回已知最终结果或 undefined。不能调用 `run`、不能另开模型轮次；不确定就保留 unknown。

```js
import { GroupBridgeConnector } from './group-bridge-connector.mjs';

// config 来自用户复制的连接配置；nativeHost 是宿主维护者要实现的薄适配。
const connector = new GroupBridgeConnector({
  ...config,
  stateFile: privateConnectorStateFile,
  cancellation: nativeHost.supportsRealCancellation,
}, {
  run: (job, context) => nativeHost.enqueueIsolatedGroupTurn(job, context),
  recover: job => nativeHost.lookupExistingGroupRun(job),
});
await connector.run(shutdownSignal);
```

模块使用 Node 22+，只负责网络与受限状态文件，不执行 Shell、不登录模型。断线可恢复通信、重复提交同一结果；不会因为超时自动重跑模型。状态回调已合并相同状态，心跳不触发模型或全量界面刷新。

## 对已有 QQ 与星丛 Wake 接法的复用建议

复用宿主 QQ 通道已经完成的“后台接收 → 会话身份 → 正常队列 → 绑定回程”的结构，但提供独立的星丛 provider 与回程适配。不得冒充 QQ、微信或普通 Web 用户消息。

现有星丛 Wake 固定原线程校验和静默回程继续保留给旧接法。新桥要使用独立会话映射，不依赖当前日常线程，不把最终文字丢弃后再要求模型通过旧 MCP 发送。

## 真实验收清单

- 一条测试群消息真实往返；星丛群里自动显示一次回复，单聊、其他群和 QQ 无回显。
- 两个群得到不同原生线程；重启连接程序后继续各自线程，日常单聊线程不变。
- 忙碌时排队；已接受、执行、等待审批和完成如实上报。多线程不代表必须并行执行。
- 断线恢复、停止后迟到结果、撤销 Key、移除再加入成员均不能串线或重复执行。
- 模型与宿主错误不吞掉；无法确认结果保留 unknown，不自动补跑，不擅自新建线程恢复。
- 单聊附件、交付、既有原生工具、记忆和账号配置回归。

星丛模拟宿主通过仅证明协议和本机实现，不代表此宿主已经实现上述接线。宿主修改和真实测试需独立记录。
