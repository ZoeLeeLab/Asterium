import { partnerStatusLabel } from './partnerStatusLabel';
import {
  Check,
  ChevronDown,
  CircleAlert,
  FileCheck2,
  FilePenLine,
  FileSearch,
  Globe2,
  LoaderCircle,
  ListTodo,
  MonitorCheck,
  PlugZap,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  TerminalSquare,
  Wrench,
} from 'lucide-react';
import { useReplyLayout } from './creation/runtime/useReplyLayout';
import { ReplyContext } from './creation/runtime/replyState';
import { Fragment, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import type { Conversation, Message, TurnOperationCategory, TurnTimelineItem } from '../../types/domain';
import { visibleAssistantText } from '../../app/messageQuote';
import { friendlyRuntimeErrorMessage } from '../../app/runtimeErrorPresentation';
import { MarkdownContent } from './MarkdownContent';
import { SelectableMessageText } from './SelectableMessageText';
import { toolPresentation, type ToolSemantic } from './toolPresentation';
import { runtimeOperationLabel } from './runtimeOperationLabel';
import { UserInputRow } from './UserInputCard';

interface DelegationReceipt {
  id: string;
  requestId: string;
  card: ReactNode;
}

interface TurnTimelineProps {
  creationConversationId?: string;
  message: Message;
  delegationReceipts?: DelegationReceipt[];
  partnerName: string;
  pendingAuthorization?: Conversation['pendingAuthorization'];
  pendingUserInput?: Conversation['pendingUserInput'];
  onResolveAuthorization: (decision: 'allow_once' | 'deny', persistExtensionTrust?: boolean, nativeOptionId?: string) => void;
  onResolveUserInput: (answers: Record<string, string[]>, customAnswers?: Record<string, string>, requestId?: string) => void | Promise<void>;
  onOpenArtifact: (artifactId: string) => void;
  onLocalArtifactLink?: (href: string) => void;
  onLocalArtifactContextMenu?: (href: string, event: ReactMouseEvent<HTMLElement>) => void;
  onArtifactContextMenu?: (artifactId: string, event: ReactMouseEvent<HTMLElement>) => void;
  onQuoteSelection?: (text: string, x: number, y: number) => void;
}

type TextItem = Extract<TurnTimelineItem, { kind: 'text' }>;
type ProcessItem = Exclude<TurnTimelineItem, TextItem>;
type ReasoningItem = Extract<ProcessItem, { kind: 'reasoning' }>;
type FileItem = Extract<ProcessItem, { kind: 'file' }>;
type ActionItem = Extract<ProcessItem, { kind: 'tool' | 'computer' }>;
type ActionRow = ActionItem & { history: ActionItem[]; files: FileItem[] };
type ProcessRow = Exclude<ProcessItem, ActionItem | ReasoningItem> | ActionRow;
type ActionClusterRow = ActionRow | FileItem;
type ReasoningBlock = { kind: 'reasoning'; id: string; segments: ReasoningItem[][] };
type TimelineBlock =
  | { kind: 'text'; id: string; text: string }
  | ReasoningBlock
  | { kind: 'actions'; id: string; rows: ActionClusterRow[] }
  | { kind: 'delegation'; receipt: DelegationReceipt }
  | { kind: 'entry'; id: string; row: Exclude<ProcessItem, ActionItem | ReasoningItem | FileItem> };

const emptyReceipts: readonly DelegationReceipt[] = [];

export function TurnTimeline({ creationConversationId, message, delegationReceipts, partnerName, pendingAuthorization, pendingUserInput, onResolveAuthorization, onResolveUserInput, onOpenArtifact, onLocalArtifactLink, onLocalArtifactContextMenu, onArtifactContextMenu, onQuoteSelection }: TurnTimelineProps) {
  const timeline = message.timeline;
  const receipts = delegationReceipts?.length ? delegationReceipts : emptyReceipts;
  const completed = message.runState === 'completed';
  const cacheParse = !message.isStreaming && (completed || message.runState === undefined);
  const coalescedTimeline = useMemo(() => timeline ? coalesceActionEvents(timeline) : [], [timeline]);
  const blocks = useMemo(() => timeline?.length ? buildTimelineBlocks(timeline, coalescedTimeline, receipts, completed) : [],
    [timeline, coalescedTimeline, receipts, completed]);
  const liveText = message.isStreaming && blocks.at(-1);
  const layout = useReplyLayout(message, creationConversationId, cacheParse, blocks);
  function creationScope(text: string, segment: string) {
    if (!creationConversationId || (!text.includes('```asterium') && !text.includes('`ui:<')) || message.error || message.runState === 'failed' || message.runState === 'cancelled') return;
    return cacheParse ? JSON.stringify([creationConversationId, message.id, segment, message.authorId]) : 'pending';
  }

  if (!timeline?.length) return <ReplyContext.Provider value={layout}><div className="turn-timeline">
    {receipts.map(receipt => <Fragment key={receipt.id}>{receipt.card}</Fragment>)}
    {visibleAssistantText(message.content) && <SelectableMessageText className="assistant-quote-source" onSelection={onQuoteSelection}><MarkdownContent creationScope={creationScope(message.content, 'body')} cacheParse={cacheParse} streaming={message.isStreaming} onLocalArtifactLink={onLocalArtifactLink} onLocalArtifactContextMenu={onLocalArtifactContextMenu}>{visibleAssistantText(message.content)}</MarkdownContent></SelectableMessageText>}
    {message.toolNote && <details className="timeline-entry state-success"><summary><Check size={15} /><span>{message.toolNote}</span></summary></details>}
    {message.error && <div data-feedback="error" className="timeline-entry timeline-entry--error state-failure"><CircleAlert size={15} /><span>{friendlyErrorLabel(message.error.message, partnerName, message.error)}</span></div>}
  </div></ReplyContext.Provider>;

  return <ReplyContext.Provider value={layout}><div className="turn-timeline" onContextMenu={onArtifactContextMenu && ((event) => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const id = event.target.closest<HTMLButtonElement>('button[data-artifact-id]')?.dataset.artifactId;
    if (id) onArtifactContextMenu(id, event);
  })}>
    {blocks.map((block) => {
      if (block.kind === 'text') {
        const text = visibleAssistantText(block.text);
        return text ? <SelectableMessageText key={block.id} className="assistant-quote-source turn-text-segment" onSelection={onQuoteSelection}><MarkdownContent creationScope={creationScope(text, block.id)} cacheParse={cacheParse} streaming={liveText === block} onLocalArtifactLink={onLocalArtifactLink} onLocalArtifactContextMenu={onLocalArtifactContextMenu}>{text}</MarkdownContent></SelectableMessageText> : null;
      }
      if (block.kind === 'reasoning') return <ReasoningRow key={block.id} segments={block.segments} partnerName={partnerName} />;
      if (block.kind === 'delegation') return <Fragment key={block.receipt.id}>{block.receipt.card}</Fragment>;
      if (block.kind === 'actions') return <ActionGroup key={block.id} rows={block.rows} partnerName={partnerName} onOpenArtifact={onOpenArtifact} />;
      return <TimelineRow key={block.id} row={block.row} partnerName={partnerName} messageError={message.error} pendingAuthorization={pendingAuthorization} pendingUserInput={pendingUserInput} onResolveAuthorization={onResolveAuthorization} onResolveUserInput={onResolveUserInput} onOpenArtifact={onOpenArtifact} />;
    })}
  </div></ReplyContext.Provider>;
}

function ActionGroup({ rows, partnerName, onOpenArtifact }: {
  rows: ActionClusterRow[];
  partnerName: string;
  onOpenArtifact: (artifactId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const renderRow = (row: ActionClusterRow) => <TimelineRow key={row.id} row={row} partnerName={partnerName}
    onResolveAuthorization={() => undefined} onResolveUserInput={() => undefined} onOpenArtifact={onOpenArtifact} />;
  const actions = rows.filter((row): row is ActionRow => row.kind !== 'file');
  const groups = actions.map(actionGroupCategory);
  const repeated = actions.length === 3 && groups.every(group => group.key === groups[0].key);
  const commandPair = actions.length === 2 && groups.every(group => group.semantic === 'command');
  const consecutive = actions.length >= 2 && actions.every(action => action.state === 'success');
  if (actions.length <= 3 && !repeated && !commandPair && !consecutive) return <>{rows.map(renderRow)}</>;

  const counts = new Map<string, number>();
  for (const { label } of groups) counts.set(label, (counts.get(label) ?? 0) + 1);
  const label = [...counts].map(([name, count]) => `${name} ${count} 次`).join(' · ');
  const running = actions.filter(row => row.state === 'running').length;
  const state = running ? 'running' : 'success';

  return <>
    <details className={`timeline-tool-group state-${state}`} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <span>
          {label}
          {running > 0 && <span className="timeline-tool-group__running"> · 正在执行 {running} 条</span>}
        </span>
        <OutcomeIcon state={state} /><ChevronDown size={12} />
      </summary>
      {open && <div className="timeline-tool-group__body">{actions.map(renderRow)}</div>}
    </details>
    {rows.filter(row => row.kind === 'file').map(renderRow)}
  </>;
}

const actionGroupLabels: Record<ToolSemantic, string> = {
  generic: '其他工具',
  file_read: '读取文件',
  file_write: '写入文件',
  directory_list: '查看目录',
  local_search: '搜索文件',
  delete: '删除内容',
  command: '运行命令',
  web: '查资料',
  computer: '电脑操作',
  image_generation: '画图',
  collaboration: '协作',
  delegate_dispatch: '派出小弟',
  delegate_wait: '等待汇报',
  extension: '扩展能力',
  message_send: '发送消息',
  reminder_create: '创建提醒',
  notebook: '项目笔记',
  task_contract: '项目任务',
  automation: '自动化任务',
  mcp_install: '配置 MCP',
  skill_run: '运行脚本',
  group_directory: '群聊成员',
  group_history: '群聊记录',
  mail_accounts: '邮箱列表',
  mail_search: '搜索邮件',
  mail_read: '阅读邮件',
  search: '搜索资料',
  workspace: '工作区设置',
};

function actionGroupCategory(row: ActionRow) {
  const { category, semantic } = actionPresentation(row);
  const label = actionGroupLabels[semantic];
  if (semantic !== 'generic') return { label, key: label, semantic };
  const name = row.kind === 'tool' ? row.presentationName ?? row.toolName : undefined;
  return { label: category === 'mcp' ? 'MCP 工具' : label, key: name?.toLowerCase() || row.toolCallId, semantic };
}

function OutcomeIcon({ state }: { state: 'running' | 'success' | 'failure' }) {
  if (state === 'running') return <LoaderCircle className="timeline-outcome is-spinning" size={15} />;
  if (state === 'failure') return <CircleAlert className="timeline-outcome" size={15} />;
  return <Check className="timeline-outcome" size={15} />;
}

function TimelineRow({ row, partnerName = '伙伴', messageError, pendingAuthorization, pendingUserInput, onResolveAuthorization, onResolveUserInput, onOpenArtifact }: {
  row: ProcessRow;
  partnerName?: string;
  messageError?: Message['error'];
  pendingAuthorization?: Conversation['pendingAuthorization'];
  pendingUserInput?: Conversation['pendingUserInput'];
  onResolveAuthorization: (decision: 'allow_once' | 'deny', persistExtensionTrust?: boolean, nativeOptionId?: string) => void;
  onResolveUserInput: (answers: Record<string, string[]>, customAnswers?: Record<string, string>, requestId?: string) => void | Promise<void>;
  onOpenArtifact: (artifactId: string) => void;
}) {
  if (row.kind === 'file') return <button className="timeline-file" type="button" data-artifact-id={row.artifactId} onClick={() => onOpenArtifact(row.artifactId)}><FileCheck2 size={15} /><span><strong>{row.name}</strong><small>文件送到了</small></span><em>预览</em></button>;
  if (row.kind === 'authorization') {
    const active = pendingAuthorization?.authorizationId === row.authorizationId;
    return <AuthorizationRow row={{ ...row, summary: partnerStatusLabel(row.summary, partnerName) }} active={active} interactive={pendingAuthorization?.resolution !== 'display_only'} targets={active ? pendingAuthorization?.targets : undefined} extensionTrust={active ? pendingAuthorization?.extensionTrust : undefined} nativeOptions={active ? pendingAuthorization?.nativeOptions : undefined} onResolveAuthorization={onResolveAuthorization} />;
  }
  if (row.kind === 'user_input') return <UserInputRow key={row.requestId} row={row} active={pendingUserInput?.requestId === row.requestId} onResolve={(answers, customAnswers) => onResolveUserInput(answers, customAnswers, row.requestId)} />;
  if (row.kind === 'plan') return <details className={`timeline-entry timeline-entry--plan state-${row.state}`} open={row.state === 'running'}><summary><ListTodo size={15} /><span>{row.summary}</span>{row.detail && <ChevronDown size={13} />}</summary>{row.detail && <pre>{row.detail}</pre>}</details>;
  if (row.kind === 'tool' || row.kind === 'computer') return <OperationRow row={row} partnerName={partnerName} onOpenArtifact={onOpenArtifact} />;
  if (row.kind === 'error') return <div data-feedback="error" className="timeline-entry timeline-entry--error state-failure"><CircleAlert size={15} /><span>{friendlyErrorLabel(row.summary, partnerName, messageError)}</span></div>;
  return <div className={`timeline-entry timeline-entry--status state-${row.state}`}><OutcomeIcon state={row.state} /><span>{friendlyStatusLabel(row.summary, row.state, partnerName)}</span></div>;
}

function AuthorizationRow({ row, active, interactive, targets, extensionTrust, nativeOptions, onResolveAuthorization }: {
  row: Extract<ProcessRow, { kind: 'authorization' }>;
  active: boolean;
  interactive: boolean;
  targets?: string[];
  nativeOptions?: NonNullable<Conversation['pendingAuthorization']>['nativeOptions'];
  extensionTrust?: NonNullable<Conversation['pendingAuthorization']>['extensionTrust'];
  onResolveAuthorization: (decision: 'allow_once' | 'deny', persistExtensionTrust?: boolean, nativeOptionId?: string) => void;
}) {
  const nativeCommand = row.purpose === 'command_native';
  const action = nativeCommand ? '本次 Native（无沙箱）命令' : row.purpose === 'workspace_add' ? '持久加入工作区' : row.purpose === 'workspace_remove' ? '移除持久工作区' : authorizationActionLabel(row.action);
  const locations = authorizationLocations(row.detail, targets);
  const workspaceChange = row.purpose === 'workspace_add' || row.purpose === 'workspace_remove';
  const allowLabel = nativeCommand ? '仅本次无沙箱运行' : row.purpose === 'workspace_add' ? '加入工作区' : row.purpose === 'workspace_remove' ? '移除工作区' : '允许一次';
  if (!active && row.state !== 'running') {
    const allowed = row.decision !== 'deny' && row.state === 'success';
    const Icon = allowed ? ShieldCheck : ShieldX;
    const label = `${row.extensionTrustGranted ? '已持续信任扩展' : allowed ? '已允许' : '已拒绝'} · ${action}`;
    if (!locations.length) return <div className={`timeline-authorization-record state-${row.state}`}><Icon size={13} /><span>{label}</span></div>;
    return <details className={`timeline-authorization-record state-${row.state}`}>
      <summary><Icon size={13} /><span>{label}</span><ChevronDown size={12} /></summary>
      <div><p>{row.summary}</p><pre>{locations.join('\n')}</pre></div>
    </details>;
  }
  return <section className={`timeline-authorization-card risk-${row.risk ?? 'medium'}`}>
    <header><span className="timeline-authorization-card__icon"><ShieldAlert size={15} /></span><span><strong>需要你的确认</strong><small>{action}</small></span><em>{authorizationRiskLabel(row.risk)}</em></header>
    <p>{row.summary}</p>
    {nativeCommand && <small className="timeline-authorization-scope">仅批准下列命令和工作目录。本次进程不受沙箱工作区和联网开关限制，可访问当前星丛身份有权访问的电脑资源；不额外提权，不改变会话权限或全局设置。</small>}
    {extensionTrust && <small className="timeline-authorization-scope">持续信任「{extensionTrust.name}」后，{extensionTrust.kind === 'skill' ? '仅此技能包的脚本' : '此 MCP 的工具'}在已绑定 API 伙伴的普通模式免逐次确认；只读和 Plan 仍禁止执行。信任可撤销，配置或内容变更后需重新确认。</small>}
    {workspaceChange && <small className="timeline-authorization-scope">这会持续改变该伙伴的工作区，并同步到设置页；移除授权不会删除文件。</small>}
    {locations.length > 0 && <details className="timeline-authorization-targets" open={nativeCommand}><summary>{nativeCommand ? '查看命令与工作目录' : '查看请求位置'}<ChevronDown size={12} /></summary><pre>{locations.join('\n')}</pre></details>}
    {interactive && nativeOptions?.length ? <footer>{nativeOptions.map(option => <button key={option.optionId} type="button" data-native-option-kind={option.kind} onClick={() => onResolveAuthorization(option.kind.startsWith('allow') ? 'allow_once' : 'deny', false, option.optionId)}>{option.name}</button>)}</footer> : interactive ? <footer><button type="button" onClick={() => onResolveAuthorization('deny')}>拒绝</button><button type="button" onClick={() => onResolveAuthorization('allow_once')}>{allowLabel}</button>{extensionTrust && <button type="button" onClick={() => onResolveAuthorization('allow_once', true)}>允许并持续信任此 {extensionTrust.kind === 'skill' ? 'Skill' : 'MCP'}</button>}</footer> : <small>此接回伙伴只提供事件展示，请在原伙伴端处理。</small>}
  </section>;
}

function authorizationActionLabel(action: Extract<ProcessRow, { kind: 'authorization' }>['action']) {
  return ({
    read_file: '读取文件',
    write_file: '写入文件',
    delete_file: '删除文件',
    run_command: '运行脚本或命令',
    computer_control: '操作电脑',
    external_side_effect: '执行外部操作',
  } as const)[action ?? 'external_side_effect'];
}

function authorizationRiskLabel(risk: Extract<ProcessRow, { kind: 'authorization' }>['risk']) {
  return risk === 'high' ? '高风险' : risk === 'low' ? '低风险' : '需留意';
}

function ReasoningRow({ segments, partnerName }: { segments: ReasoningItem[][]; partnerName: string }) {
  const [open, setOpen] = useState(false);
  const last = segments.at(-1)!.at(-1)!;
  const { state } = last;
  const label = state === 'running' ? partnerName + '正在思考…' : state === 'failure' ? '思考中断' : '想好了';
  // Don't concatenate hidden deltas. One expanded body shares one Markdown worker.
  const detail = useMemo(() => open
    ? segments.map(segment => segment.reduce<string | undefined>((text, row) => mergeDetail(text, row.detail), undefined)).join('\n\n')
    : undefined, [open, segments]);
  if (!last.detail) return <div className={`timeline-reasoning timeline-reasoning--plain state-${state}`}><span>{label}</span><OutcomeIcon state={state} /></div>;
  return <details className={`timeline-reasoning timeline-reasoning--visible state-${state}`} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><span>{label}{segments.length > 1 && ` · ${segments.length} 段`}</span>{state !== 'success' && <OutcomeIcon state={state} />}<ChevronDown size={12} /></summary>
    {detail && <div className="timeline-reasoning__body"><MarkdownContent streaming={state === 'running'} cacheParse={state === 'success'} deferLongParse>{detail}</MarkdownContent></div>}
  </details>;
}

function OperationRow({ row, partnerName, onOpenArtifact }: { row: ActionRow; partnerName: string; onOpenArtifact: (artifactId: string) => void }) {
  const presentation = actionPresentation(row);
  const { category, semantic } = presentation;
  const meta = categoryMeta(category);
  const Icon = meta.icon;
  const fileNames = operationFileNames(row);
  const fileWriteKind = category === 'file_write' ? operationFileWriteKind(row) : undefined;
  const action = ['workspace', 'notebook', 'task_contract', 'automation'].includes(semantic) ? operationDetailValue(row.detail, 'action') : undefined;
  const label = runtimeOperationLabel(category, semantic, row.state, partnerName, fileNames, fileWriteKind, action, presentation.failureLabel);
  const previewFile = row.files.length === 1 ? row.files[0] : undefined;
  return <div className={`timeline-operation timeline-operation--plain timeline-operation--${category} state-${row.state}`}>
    <Icon size={13} />
    {previewFile
      ? <button className="timeline-operation__label-button" type="button" data-artifact-id={previewFile.artifactId} onClick={() => onOpenArtifact(previewFile.artifactId)} title={`预览 ${previewFile.name}`}>{label}</button>
      : <span>{label}</span>}
    <OutcomeIcon state={row.state} />
    {row.files.length > 1 && <div className="timeline-operation__previews">{row.files.map((file) => <button className="timeline-operation__preview" key={file.artifactId} type="button" data-artifact-id={file.artifactId} onClick={() => onOpenArtifact(file.artifactId)} title={`预览 ${file.name}`}>预览</button>)}</div>}
  </div>;
}

function actionPresentation(row: ActionItem) {
  if (row.kind === 'computer') return toolPresentation('computer');
  const name = row.presentationName ?? row.toolName;
  // Only automation reports need input inspection to decide visibility.
  return toolPresentation(name, /asterium_automation$/i.test(name?.trim() ?? '') ? operationDetailValue(row.detail, 'action') : undefined);
}

function actionCategory(row: ActionItem): TurnOperationCategory {
  return actionPresentation(row).category;
}

function categoryMeta(category: TurnOperationCategory) {
  return {
    tool: { label: '工具调用', icon: Wrench },
    command: { label: '命令运行', icon: TerminalSquare },
    mcp: { label: 'MCP 调用', icon: PlugZap },
    file_read: { label: '文件读取', icon: FileSearch },
    file_write: { label: '文件修改', icon: FilePenLine },
    web: { label: '网页操作', icon: Globe2 },
    computer: { label: '电脑操作', icon: MonitorCheck },
  }[category];
}

function buildTimelineBlocks(timeline: TurnTimelineItem[], coalescedTimeline: TurnTimelineItem[], delegationReceipts: readonly DelegationReceipt[], completed: boolean): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];
  let pendingActions: ActionItem[] = [];
  let reasoning: ReasoningBlock | undefined;
  let previousReasoning: ReasoningItem | undefined;
  const authorizationToolIds = new Set(timeline.flatMap((item) => item.kind === 'authorization' && item.toolCallId ? [item.toolCallId] : []));
  const suppressedActionIds = new Set(coalescedTimeline.flatMap((item) => {
    if (item.kind !== 'tool') return [];
    const presentation = actionPresentation(item);
    if (presentation.mode === 'hidden' || presentation.mode === 'standalone_card') return [item.toolCallId];
    if (presentation.mode !== 'approval') return [];
    const action = operationDetailValue(item.detail, 'action');
    return (item.state === 'running' || (action !== 'add' && action !== 'remove') || authorizationToolIds.has(item.toolCallId)) ? [item.toolCallId] : [];
  }));
  const actionIds = new Set(coalescedTimeline.flatMap((item) => (item.kind === 'tool' || item.kind === 'computer') && !suppressedActionIds.has(item.toolCallId) ? [item.toolCallId] : []));
  const linkedFiles = new Map<string, FileItem[]>();
  for (const item of timeline) {
    if (item.kind !== 'file' || !item.toolCallId || !actionIds.has(item.toolCallId)) continue;
    linkedFiles.set(item.toolCallId, [...(linkedFiles.get(item.toolCallId) ?? []), item]);
  }
  const authorizationSummaries = new Set(
    timeline.filter((item) => item.kind === 'authorization').map((item) => item.summary.trim()),
  );
  const pendingAuthorizationToolIds = new Set(
    timeline.flatMap((item) => item.kind === 'authorization' && item.state === 'running' && item.toolCallId ? [item.toolCallId] : []),
  );

  const receiptsByCall = new Map(delegationReceipts.map(receipt => [receipt.requestId, receipt]));
  if (completed && delegationReceipts.length === 1) {
    // Some hosts retain a receipt without the tool call ID. Match only a unique dispatch in a finished turn.
    const dispatches = coalescedTimeline.filter(item => item.kind === 'tool' && actionPresentation(item).semantic === 'delegate_dispatch');
    const dispatch = dispatches[0];
    if (dispatches.length === 1 && dispatch.kind === 'tool' && dispatch.state === 'success') {
      receiptsByCall.set(dispatch.toolCallId, delegationReceipts[0]);
    }
  }
  const placedReceipts = new Set<string>();

  const pushActions = (items: Array<ActionItem | FileItem>) => {
    if (items.length) blocks.push({ kind: 'actions', id: `actions-${items[0].id}`, rows: buildActionRows(items, linkedFiles) });
  };
  const flushActions = () => {
    if (!pendingActions.length) return;
    if (pendingActions.every(action => action.state === 'success')) {
      pushActions(pendingActions);
      pendingActions = [];
      return;
    }
    // Keep consecutive commands together even in a short mixed segment while running.
    let start = 0;
    let commandStart = 0;
    for (let i = 0; i <= pendingActions.length; i++) {
      const item = pendingActions[i];
      if (item && actionPresentation(item).semantic === 'command') continue;
      if (i - commandStart >= 2) {
        pushActions(pendingActions.slice(start, commandStart));
        pushActions(pendingActions.slice(commandStart, i));
        start = i;
      }
      commandStart = i + 1;
    }
    pushActions(pendingActions.slice(start));
    pendingActions = [];
  };

  for (const item of coalescedTimeline) {
    if (item.kind === 'reasoning') {
      if (item.state === 'failure') {
        flushActions();
        blocks.push({ kind: 'reasoning', id: item.id, segments: [[item]] });
        previousReasoning = undefined;
        continue;
      }
      if (!item.detail) continue;
      // Keep a single stable disclosure per reply. Interleaved summaries do
      // not split commands, and adjacent streaming fragments stay together.
      if (!reasoning) {
        reasoning = { kind: 'reasoning', id: item.id, segments: [] };
        blocks.push(reasoning);
      }
      if (previousReasoning && previousReasoning.reasoningId === item.reasoningId && previousReasoning.summary === item.summary) {
        reasoning.segments.at(-1)!.push(item);
      } else reasoning.segments.push([item]);
      previousReasoning = item;
      continue;
    }
    const afterReasoning = Boolean(previousReasoning);
    previousReasoning = undefined;
    if (item.kind === 'status' && /已完成回复[。.]?$/.test(item.summary)) continue;
    if (item.kind === 'status' && authorizationSummaries.has(item.summary.trim())) continue;
    if (item.kind === 'status' && /^(?:授权已确认，.+继续工作…|已拒绝授权，.+正在调整(?:方案)?…)$/.test(item.summary)) continue;
    if (item.kind === 'status' && item.state === 'success') continue;
    if (item.kind === 'file' && item.toolCallId && actionIds.has(item.toolCallId)) continue;
    if ((item.kind === 'tool' || item.kind === 'computer') && suppressedActionIds.has(item.toolCallId)) continue;
    if ((item.kind === 'tool' || item.kind === 'computer') && pendingAuthorizationToolIds.has(item.toolCallId)) continue;
    if (item.kind === 'tool' || item.kind === 'computer' || item.kind === 'file') {
      const receipt = item.kind === 'tool' && receiptsByCall.has(item.toolCallId)
        && actionPresentation(item).semantic === 'delegate_dispatch'
        ? receiptsByCall.get(item.toolCallId)
        : undefined;
      if (item.kind === 'file' || item.state === 'failure' || receipt) {
        flushActions();
        pushActions([item]);
      } else pendingActions.push(item);
      if (receipt) {
        blocks.push({ kind: 'delegation', receipt });
        placedReceipts.add(receipt.id);
      }
      continue;
    }
    flushActions();

    const previous = blocks.at(-1);
    if (item.kind === 'text') {
      if (previous?.kind === 'text' && !afterReasoning) previous.text += item.text;
      else blocks.push({ kind: 'text', id: item.id, text: item.text });
      continue;
    }
    blocks.push({ kind: 'entry', id: item.id, row: item });
  }
  flushActions();
  const unplaced: TimelineBlock[] = delegationReceipts.filter(receipt => !placedReceipts.has(receipt.id))
    .map(receipt => ({ kind: 'delegation', receipt }));
  return [...unplaced, ...blocks];
}

function coalesceActionEvents(timeline: TurnTimelineItem[]) {
  const merged: TurnTimelineItem[] = [];
  const actionIndexes = new Map<string, number>();
  for (const item of timeline) {
    if (item.kind !== 'tool' && item.kind !== 'computer') {
      merged.push(item);
      continue;
    }
    const index = actionIndexes.get(item.toolCallId);
    if (index === undefined) {
      actionIndexes.set(item.toolCallId, merged.length);
      merged.push(item);
      continue;
    }
    const previous = merged[index];
    if (previous.kind !== 'tool' && previous.kind !== 'computer') continue;
    merged[index] = {
      ...previous,
      ...item,
      id: previous.id,
      sequence: previous.sequence,
      detail: mergedActionDetail(previous, item),
    } as TurnTimelineItem;
  }
  return merged;
}

function mergedActionDetail(previous: ActionItem, next: ActionItem) {
  const category = actionCategory(previous);
  const presentation = actionPresentation(previous);
  const keepPreviousFileReference = ['file_read', 'file_write'].includes(category)
    && fileNamesFromDetail(previous.detail).length > 0
    && fileNamesFromDetail(next.detail).length === 0;
  const actionDetail = ['notebook', 'task_contract', 'automation'].includes(presentation.semantic);
  if (keepPreviousFileReference || (presentation.preserveInputDetail && hasUsefulDetail(previous.detail)
    && (!actionDetail || operationDetailValue(previous.detail, 'action') !== undefined))) return previous.detail;
  return hasUsefulDetail(next.detail) ? next.detail : previous.detail;
}

function buildActionRows(items: Array<ActionItem | FileItem>, linkedFiles: Map<string, FileItem[]>): ActionClusterRow[] {
  const rows: ActionClusterRow[] = [];
  const actions = new Map<string, number>();
  for (const item of items) {
    if (item.kind === 'file') continue;
    const index = actions.get(item.toolCallId);
    if (index === undefined) {
      actions.set(item.toolCallId, rows.length);
      rows.push({ ...item, history: [item], files: [] });
      continue;
    }
    const current = rows[index];
    if (current.kind !== 'file') rows[index] = {
      ...current,
      ...item,
      id: current.id,
      sequence: current.sequence,
      history: [...current.history, item],
      files: current.files,
    };
  }
  for (const file of items.filter((item): item is FileItem => item.kind === 'file')) {
    const actionIndex = file.toolCallId ? actions.get(file.toolCallId) : undefined;
    const action = actionIndex === undefined ? undefined : rows[actionIndex];
    if (action && action.kind !== 'file') action.files.push(file);
    else rows.push(file);
  }
  for (const row of rows) {
    if (row.kind !== 'file') row.files.push(...(linkedFiles.get(row.toolCallId) ?? []).filter((file) => !row.files.some((current) => current.artifactId === file.artifactId)));
  }
  return rows;
}

function hasUsefulDetail(detail?: string) {
  return Boolean(detail && !/^(?:\{\}|\[\]|""|null)$/s.test(detail.trim()));
}

function operationFileNames(row: ActionRow) {
  const names = row.files.map((file) => file.name);
  const presentation = actionPresentation(row);
  if (!names.length && row.kind === 'tool' && (['file_read', 'file_write'].includes(actionCategory(row)) || presentation.semantic === 'delete')) {
    for (const event of row.history) names.push(...fileNamesFromDetail(event.detail));
  }
  return [...new Set(names)].slice(0, 4);
}

function operationFileWriteKind(row: ActionRow): 'create' | 'modify' | 'mixed' {
  const kinds = row.files.map((file) => file.changeKind).filter((kind): kind is 'create' | 'modify' => Boolean(kind));
  if (kinds.length && kinds.every((kind) => kind === 'create')) return 'create';
  if (kinds.includes('create') && kinds.includes('modify')) return 'mixed';
  if (kinds.includes('modify')) return 'modify';
  return row.kind === 'tool' && /^write$/i.test(row.toolName ?? '') ? 'create' : 'modify';
}

function fileNamesFromDetail(detail?: string) {
  if (!detail) return [];
  const candidates: string[] = [];
  try {
    collectFilePaths(JSON.parse(detail), candidates);
  } catch {
    for (const match of detail.matchAll(/(?:[A-Za-z]:[\\/]|\.\.?[\\/])[^\r\n"']+/g)) candidates.push(match[0]);
  }
  return candidates.map(fileName).filter(Boolean);
}

function collectFilePaths(value: unknown, output: string[]) {
  if (Array.isArray(value)) return value.forEach((item) => collectFilePaths(item, output));
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string' && /^(?:file_?path|path|notebook_?path)$/i.test(key)) output.push(item);
    else collectFilePaths(item, output);
  }
}

function fileName(value: string) {
  return value.trim().split(/[\\/]/).filter(Boolean).at(-1) ?? '';
}

function operationDetailValue(detail: string | undefined, key: string) {
  if (!detail) return undefined;
  try {
    const parsed = JSON.parse(detail) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return undefined;
    if (typeof parsed[key] === 'string') return parsed[key];
    // Codex native item events wrap their input; Claude/API tools use a flat object.
    for (const field of ['arguments', 'input']) {
      const value = typeof parsed[field] === 'string' ? JSON.parse(parsed[field]) : parsed[field];
      if (value && typeof value === 'object' && typeof value[key] === 'string') return value[key];
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function authorizationLocations(detail?: string, targets?: string[]) {
  const locations = [...(targets ?? [])];
  if (detail) {
    try {
      collectFilePaths(JSON.parse(detail), locations);
    } catch {
      const trimmed = detail.trim();
      if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('./') || trimmed.startsWith('../')) locations.push(trimmed);
    }
  }
  return [...new Set(locations.map((item) => item.trim()).filter(Boolean))];
}

function friendlyErrorLabel(summary: string, partnerName: string, error?: Message['error']) {
  if (error?.message === summary && error.code.startsWith('ANTIGRAVITY_')) {
    const labels: Record<string, string> = {
      ANTIGRAVITY_VERIFICATION_REQUIRED: '需要验证 Google 账号',
      ANTIGRAVITY_LOGIN_REQUIRED: '需要登录官方 Antigravity',
      ANTIGRAVITY_QUOTA_UNAVAILABLE: '官方额度暂不可用',
      ANTIGRAVITY_PERMISSION_DENIED: '操作未获授权',
      ANTIGRAVITY_ACP_EMPTY: '本轮没有返回文字',
    };
    if (labels[error.code]) return labels[error.code];
    if (error.technicalDetail?.includes('ANTIGRAVITY_ACP_TIMEOUT')) return '原生会话等待超时';
    if (error.technicalDetail?.includes('ANTIGRAVITY_ACP_CLOSED')) return partnerName + '连接中断';
  }
  const friendly = friendlyRuntimeErrorMessage(summary);
  if (friendly !== summary) return friendly;
  if (summary === 'DeepSeek API Key 无效或没有访问权限。') return 'API 密钥无效';
  if (/process exited|unknown option|stderr|transport|连接|断开/i.test(summary)) return `${partnerName}连接中断`;
  if (/权限|permission|denied|forbidden/i.test(summary)) return '操作被权限规则阻止';
  return '这次任务没有完成';
}

function friendlyStatusLabel(summary: string, state: 'running' | 'success' | 'failure', partnerName: string) {
  if (summary === '回复中断') return summary;
  if (/用户.*停止|已停止|取消/.test(summary)) return '已由用户停止';
  const namedSummary = partnerStatusLabel(summary, partnerName);
  if (state === 'running' && namedSummary !== summary) return namedSummary;
  if (/重试|retry/i.test(summary)) return `${partnerName}换个办法再试试…`;
  if (state === 'failure') return '这一步没弄成';
  return state === 'running' ? `${partnerName}正在忙这一步…` : `${partnerName}这一步搞定了`;
}

function mergeDetail(previous?: string, next?: string) {
  if (!next) return previous;
  if (!previous) return next;
  if (previous.endsWith(next)) return previous;
  if (next.startsWith(previous)) return next;
  return previous + next;
}
