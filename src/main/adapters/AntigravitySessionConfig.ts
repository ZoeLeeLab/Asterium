import { isAntigravityModelId, type AntigravityModelSelection } from '../../shared/antigravityModels';
import { record, type AntigravityAcpClient } from './AntigravityAcpClient';

export function antigravitySelect(session: Record<string, unknown>, category: string) {
  const config = (Array.isArray(session.configOptions) ? session.configOptions : []).slice(0, 64).map(record)
    .find(option => option?.category === category && option.type === 'select' && isAntigravityModelId(option.id));
  if (!config) return undefined;
  const raw = (Array.isArray(config.options) ? config.options : []).slice(0, 500).flatMap(item => {
    const group = record(item);
    return Array.isArray(group?.options) ? group.options.slice(0, 500) : [item];
  });
  const seen = new Set<string>();
  const options = raw.slice(0, 500).flatMap(item => {
    const option = record(item);
    if (!isAntigravityModelId(option?.value) || seen.has(option.value)) return [];
    seen.add(option.value);
    return [{ value: option.value, displayName: typeof option.name === 'string' ? option.name.slice(0, 200) : option.value }];
  });
  return { id: String(config.id), current: config.currentValue, options };
}

/** Apply actual offered values, checking the server's acknowledged selection. */
export async function applyAntigravitySelection(client: AntigravityAcpClient, sessionId: string,
  state: Record<string, unknown>, selection: AntigravityModelSelection | undefined) {
  let next = state;
  if (!selection) return next;
  for (const [category, value] of [['model', selection.model], ['thought_level', selection.thinkingLevel]] as const) {
    if (value === undefined) continue;
    const config = antigravitySelect(next, category);
    if (!config || !config.options.some(option => option.value === value)) throw new Error('ANTIGRAVITY_MODEL_UNAVAILABLE');
    if (config.current === value) continue;
    const result = await client.request('session/set_config_option', { sessionId, configId: config.id, value });
    if (antigravitySelect(result, category)?.current !== value) throw new Error('ANTIGRAVITY_CONFIG_UNCONFIRMED');
    next = { ...next, ...result };
  }
  return next;
}
