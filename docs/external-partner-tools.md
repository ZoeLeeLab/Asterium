# 接回伙伴的单聊工具

接回伙伴可以用一次 MCP 登记获得文件交付和文字委派。工具使用星丛已有的私网 HTTPS 入口，适用于当前绑定的单聊和原线程。

## 配对

1. 在星丛打开该伙伴的单聊，确认它已连接。
2. 在「设置 → 伙伴能力中心 → 群聊 MCP」开启现有服务，并保存电脑的 Tailscale 私网 HTTPS 地址。选择该伙伴，点击「生成单聊工具凭据」。群聊凭据有自己的接入范围，单聊凭据可以独立撤销。
3. 将 [星丛单聊工具脚本](../tools/external-partner/asterium-partner-tools.cjs) 放到伙伴运行环境中。在该伙伴的 Codex MCP 配置里登记一次。命令为 `node`，参数为脚本的绝对路径。工具使用 Node 自带的 HTTP 客户端，建议 Node.js 22 或更高版本。

给工具进程配置三个环境变量。将凭据存到伙伴受保护的本机配置。

| 变量 | 值 |
| --- | --- |
| `ASTERIUM_PARTNER_TOOLS_ORIGIN` | 星丛保存的私网 HTTPS 地址 |
| `ASTERIUM_PARTNER_TOOLS_TOKEN` | 为此伙伴生成的单聊工具凭据 |
| `ASTERIUM_PARTNER_TOOLS_FILE_ROOT` | 允许交付的服务器目录，使用绝对路径 |

星丛需要保持运行。原线程改变后，为该伙伴重新生成凭据。

传输失败时，先检查 Tailscale Serve 的 `/partner-tools` 是否指向当前星丛监听的本机端口，并保留该请求路径。旧验收环境的端口可能已关闭。若工具返回 `STUDIO_MCP_UNAUTHORIZED`，检查工具进程使用的是否为当前资料目录为该伙伴签发的单聊工具凭据。若返回 `PARTNER_TOOLS_BINDING_CHANGED`，在原来的星丛单聊中确认当前线程后，重新生成单聊工具凭据并让 MCP 进程重载配置。

## 工具操作

- `deliver_file` 接收指定目录中的一个最终文件，单个最多 20 MiB。图片、PDF 和压缩包使用同一个工具。交付成功会在对应单聊显示文件卡，也可以在「文件与交付」打开、预览或另存。
- `delegate_tasks` 使用 `action=list` 查看可用的本机和 API 伙伴。用户在这次星丛单聊中明确要求委派时，用 `action=submit` 传入任务、伙伴 ID 和稳定的 `requestId`。星丛确认原线程收到了这条用户消息后，一轮内可在三分钟内提交一批只读文字任务。任务卡跟随发起委派的那条消息。用 `action=result` 和 `batchId` 查进度及结果。

在指定连接中做过一次合成图回传探测。收到的是说明缺少发图工具的文字回复，图片和附件字段为空。原图通过 `deliver_file` 传输。原生图片事件的格式需要有实际图片事件后才能接线。
