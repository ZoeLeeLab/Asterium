export interface AntigravityModelSelection { model: string }
export interface AntigravityModelCatalog {
  models: Array<{ model: string; displayName: string }>;
  currentModel?: string;
}
export interface AntigravityModelListRequest { partnerId: string }

export function isAntigravityModelId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(value);
}

export function isAntigravityModelSelection(value: unknown): value is AntigravityModelSelection {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && 'model' in value && isAntigravityModelId(value.model);
}
