import { isAntigravityModelId, type AntigravityModelCatalog } from '../../shared/antigravityModels';
import { record } from './AntigravityAcpClient';
import { antigravitySelect } from './AntigravitySessionConfig';

/** ACP's model IDs include the thinking level where the official CLI reports it. */
export function antigravityModelCatalog(session: Record<string, unknown>): AntigravityModelCatalog {
  const state = record(session.models);
  const seen = new Set<string>();
  const models: AntigravityModelCatalog['models'] = [];
  if (Array.isArray(state?.availableModels)) for (const item of state.availableModels.slice(0, 500)) {
    const entry = record(item);
    if (!entry || !isAntigravityModelId(entry.modelId) || seen.has(entry.modelId)) continue;
    seen.add(entry.modelId);
    models.push({ model: entry.modelId, displayName: typeof entry.name === 'string' && entry.name.trim() ? entry.name.slice(0, 200) : entry.modelId });
  }
  const config = antigravitySelect(session, 'model');
  const thinking = antigravitySelect(session, 'thought_level');
  return { models: config ? config.options.map(option => ({ model: option.value, displayName: option.displayName })) : models,
    ...(isAntigravityModelId(config?.current ?? state?.currentModelId) ? { currentModel: String(config?.current ?? state?.currentModelId) } : {}),
    ...(thinking ? { thinkingLevels: thinking.options.slice(0, 64), ...(isAntigravityModelId(thinking.current) ? { currentThinkingLevel: thinking.current } : {}) } : {}),
  };
}
