export interface AntigravityModelSelection { model: string; thinkingLevel?: string }
export interface AntigravityModelCatalog {
  models: Array<{ model: string; displayName: string }>;
  currentModel?: string;
  thinkingLevels?: Array<{ value: string; displayName: string }>;
  currentThinkingLevel?: string;
}
export interface AntigravitySessionState {
  catalog: AntigravityModelCatalog;
  planAvailable: boolean;
  commands: Array<{ name: string; description: string }>;
}
export interface AntigravityModelListRequest { partnerId: string }

export function isAntigravityModelId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(value);
}

export function isAntigravityModelSelection(value: unknown): value is AntigravityModelSelection {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && 'model' in value && isAntigravityModelId(value.model)
    && (!('thinkingLevel' in value) || value.thinkingLevel === undefined || isAntigravityModelId(value.thinkingLevel));
}

export function isAntigravitySessionState(value: unknown): value is AntigravitySessionState {
  if (!value || typeof value !== 'object') return false;
  const state = value as AntigravitySessionState;
  const catalog = state.catalog;
  return typeof state.planAvailable === 'boolean' && Boolean(catalog)
    && Array.isArray(catalog.models) && catalog.models.length <= 500
    && catalog.models.every(model => isAntigravityModelId(model?.model) && typeof model.displayName === 'string' && model.displayName.length <= 200)
    && (catalog.currentModel === undefined || isAntigravityModelId(catalog.currentModel))
    && (catalog.currentThinkingLevel === undefined || isAntigravityModelId(catalog.currentThinkingLevel))
    && (catalog.thinkingLevels === undefined || Array.isArray(catalog.thinkingLevels) && catalog.thinkingLevels.length <= 64
      && catalog.thinkingLevels.every(level => isAntigravityModelId(level?.value) && typeof level.displayName === 'string' && level.displayName.length <= 200))
    && Array.isArray(state.commands) && state.commands.length <= 64
    && state.commands.every(command => typeof command?.name === 'string' && /^[a-zA-Z0-9][\w-]{0,63}$/.test(command.name)
      && typeof command.description === 'string' && command.description.length <= 500);
}
