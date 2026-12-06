import { isAntigravityModelId, type AntigravityModelCatalog } from '../../shared/antigravityModels';
import { record } from './AntigravityAcpClient';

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
  return { models, ...(isAntigravityModelId(state?.currentModelId) ? { currentModel: state.currentModelId } : {}) };
}
