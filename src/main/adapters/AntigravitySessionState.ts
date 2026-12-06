import type { AntigravitySessionState } from '../../shared/antigravityModels';
import { antigravityModelCatalog } from './antigravityModels';
import { record } from './AntigravityAcpClient';
import { antigravitySelect } from './AntigravitySessionConfig';

/** Bounded metadata only; never retain replayed messages or native history. */
export class AntigravitySessionStateTracker {
  data: Record<string, unknown> = {};
  private commands: AntigravitySessionState['commands'] = [];

  reset() { this.data = {}; this.commands = []; }
  merge(data: Record<string, unknown>) { this.data = { ...this.data, ...data }; }
  update(update: Record<string, unknown>) {
    if (update.sessionUpdate === 'config_option_update' && Array.isArray(update.configOptions)) {
      this.merge({ configOptions: update.configOptions.slice(0, 64) }); return true;
    }
    if (update.sessionUpdate === 'current_model_update' && typeof update.currentModelId === 'string') {
      this.merge({ models: { ...record(this.data.models), currentModelId: update.currentModelId } }); return true;
    }
    if (update.sessionUpdate !== 'available_commands_update') return false;
    const seen = new Set<string>();
    this.commands = (Array.isArray(update.availableCommands) ? update.availableCommands : []).slice(0, 64).flatMap(item => {
      const command = record(item);
      if (typeof command?.name !== 'string' || !/^[a-zA-Z0-9][\w-]{0,63}$/.test(command.name) || seen.has(command.name)) return [];
      seen.add(command.name);
      return [{ name: command.name, description: typeof command.description === 'string' ? command.description.slice(0, 500) : '' }];
    });
    return true;
  }
  snapshot() {
    return { catalog: { ...antigravityModelCatalog(this.data) }, commands: this.commands,
      planAvailable: Boolean(antigravitySelect(this.data, 'mode')?.options.some(option => option.value === 'plan')) };
  }
}
