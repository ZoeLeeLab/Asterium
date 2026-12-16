export const networkProviders = {
  brave: { title: 'Brave Search', connection: '官方搜索 API · 需要 API Key' },
  duckduckgo: { title: 'DuckDuckGo Lite', connection: '公开搜索页面 · 免 Key', host: 'lite.duckduckgo.com' },
  bing: { title: 'Bing RSS', connection: '公开 RSS 搜索 · 免 Key', host: 'www.bing.com' },
  baidu: { title: '百度搜索', connection: '百度千帆 MCP · 需要服务地址和 API Key' },
} as const;

type NetworkProvider = keyof typeof networkProviders;
type ExtensionSelection = { id: string } | 'new';

export const networkProviderIds = Object.keys(networkProviders) as NetworkProvider[];

export type CapabilityConfiguration =
  | { kind: 'mcp'; selection?: ExtensionSelection }
  | { kind: 'skills'; selection?: ExtensionSelection }
  | { kind: 'studio-mcp' }
  | { kind: 'partner-tools' }
  | { kind: 'studio-service' }
  | { kind: 'qq' }
  | { kind: 'mail' }
  | { kind: 'network'; provider: 'brave' | 'baidu' };
