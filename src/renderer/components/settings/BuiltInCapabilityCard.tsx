import { ChevronDown } from 'lucide-react';
import { runtimeOperationLabel } from '../chat/runtimeOperationLabel';
import { toolPresentation } from '../chat/toolPresentation';
import type { BuiltInCapability } from './partnerBuiltInCapabilities';

const exampleActions: Record<string, string> = {
  asterium_workspace: 'add',
  project_notebook: 'read',
  asterium_task: 'submit_handoff',
  asterium_automation: 'create',
};

const runtimeStages = [
  { state: 'running', label: '进行中' },
  { state: 'success', label: '已完成' },
  { state: 'failure', label: '未完成' },
] as const;

function runtimeExamples(toolName: string) {
  const action = exampleActions[toolName];
  const presentation = toolPresentation(toolName, action);
  if (toolName === 'request_user_input') return [{ label: '待确认', text: '在对话中弹出确认卡片' }];
  if (presentation.mode === 'standalone_card') return [{ label: '已完成', text: '在对话中显示交付文件卡片' }];
  if (presentation.mode === 'hidden') return [{ label: '后台', text: '后台处理' }];
  return runtimeStages.map(({ state, label }) => presentation.mode === 'approval' && state === 'running'
    ? { label: '待确认', text: '需要授权时显示审批卡片' }
    : { label, text: runtimeOperationLabel(presentation.category, presentation.semantic, state, '伙伴', [], undefined, action, presentation.failureLabel) });
}

function RuntimeExamples({ toolName }: { toolName: string }) {
  return <span className="capability-runtime-examples">
    {runtimeExamples(toolName).map(({ label, text }) => <span key={label} title={label}>{text}</span>)}
  </span>;
}

export function BuiltInCapabilityCard({ card }: { card: BuiltInCapability }) {
  const { toolNames } = card;
  return <details className="built-in-capability">
    <summary>
      <strong>{card.title}</strong>
      <ChevronDown size={15} aria-hidden="true" />
      <span className="built-in-capability-summary">{card.summary}</span>
      {toolNames
        ? <span className="built-in-tool-names">{toolNames.map(name => <code key={name}>{name}</code>)}</span>
        : card.origin && <small>{card.origin}</small>}
    </summary>
    <div className="built-in-capability-details">
      {toolNames ? <dl>
        <dt>来源</dt><dd>{card.origin}</dd>
        <dt>使用条件</dt><dd>{card.detail} 需要启用工具调用。</dd>
        <dt>运行时显示</dt><dd>
          {toolNames.length === 1 ? <RuntimeExamples toolName={toolNames[0]} /> :
            <ul>{toolNames.map(name => <li key={name}><code>{name}</code><RuntimeExamples toolName={name} /></li>)}</ul>}
        </dd>
      </dl> : <p>{card.detail}</p>}
    </div>
  </details>;
}
