import { randomUUID } from 'node:crypto';
import type { ResolveUserInputCommand, SendMessageCommand, UserInputQuestion } from '../../shared/agentProtocol';
import { record } from './AntigravityAcpClient';
import type { AntigravityEventPayload } from './AntigravityNativeEvents';

type Choice = { label: string; value: string | number | boolean };
type Field = { key: string; schema: Record<string, unknown>; choices?: Choice[]; multiple: boolean; required: boolean; question: UserInputQuestion };
type Pending = { id: string; fields: Field[]; resolve(value: Record<string, unknown>): void };
const cancel = () => ({ action: 'cancel' });

/** Keep native values private to this run; shared chat controls continue to use display labels. */
function choicesFor(schema: Record<string, unknown>): Choice[] | undefined {
  if (schema.type === 'boolean') return [{ label: 'true', value: true }, { label: 'false', value: false }];
  const variants = schema.oneOf ?? schema.anyOf;
  if (variants !== undefined) {
    if (!Array.isArray(variants) || schema.enum !== undefined) throw new Error('FORM_SCHEMA_UNSUPPORTED');
    return variants.map(raw => {
      const option = record(raw);
      if (!option || Object.keys(option).some(key => !['const', 'title'].includes(key)) || typeof option.const !== 'string'
        || typeof option.title !== 'string' || !option.title.trim()) throw new Error('FORM_SCHEMA_UNSUPPORTED');
      return { label: option.title, value: option.const };
    });
  }
  if (schema.enum === undefined) return undefined;
  if (!Array.isArray(schema.enum) || schema.enumNames !== undefined && (!Array.isArray(schema.enumNames) || schema.enumNames.length !== schema.enum.length)) throw new Error('FORM_SCHEMA_UNSUPPORTED');
  return schema.enum.map((value, index) => ({ value, label: Array.isArray(schema.enumNames) ? schema.enumNames[index] : String(value) }));
}

/** Exactly one run owns a serial, bounded queue of non-sensitive flat forms. */
export class AntigravityUserInput {
  private pending: Pending[] = [];
  private closed = false;
  get isPending() { return this.pending.length > 0; }
  constructor(private readonly command: SendMessageCommand, private readonly runId: string,
    private readonly sessionId: string, private readonly emit: (event: AntigravityEventPayload) => void) {}

  request(params: Record<string, unknown>) {
    if (this.closed || params.sessionId !== this.sessionId || params.mode !== 'form' || this.pending.length >= 8) return Promise.resolve(cancel());
    const schema = record(params.requestedSchema), properties = record(schema?.properties);
    if (schema?.type !== 'object' || !properties || Object.keys(properties).length === 0 || Object.keys(properties).length > 12) return Promise.resolve(cancel());
    const required = Array.isArray(schema.required) ? schema.required : [];
    if (required.some(key => typeof key !== 'string' || !Object.hasOwn(properties, key))) return Promise.resolve(cancel());
    const id = `antigravity-input-${randomUUID()}`;
    const fields: Field[] = [];
    for (const [key, raw] of Object.entries(properties)) {
      const field = record(raw);
      // Deliberately don't claim support for nested schemas, regexes or credential forms.
      if (!key || key.length > 128 || !field || !['string', 'integer', 'number', 'boolean', 'array'].includes(String(field.type))
        || Object.keys(field).some(name => !['type', 'title', 'description', 'default', 'enum', 'enumNames', 'oneOf', 'minLength', 'maxLength', 'minimum', 'maximum', 'items', 'minItems', 'maxItems', 'uniqueItems'].includes(name))
        || /password|secret|token|private.?key|api.?key|recovery.?code|密码|秘钥|私钥|验证码/i.test(`${key} ${field.title ?? ''} ${field.description ?? ''}`)) return Promise.resolve(cancel());
      const multiple = field.type === 'array', item = multiple ? record(field.items) : field;
      if (!item || multiple && (item.type !== 'string' || Object.keys(item).some(name => !['type', 'enum', 'enumNames', 'oneOf', 'anyOf'].includes(name)))) return Promise.resolve(cancel());
      let choices: Choice[] | undefined;
      try { choices = choicesFor(item); } catch { return Promise.resolve(cancel()); }
      if (multiple && !choices || choices && (!choices.length || choices.length > 32
        || choices.some(({ value, label }) => !['string', 'number', 'boolean'].includes(typeof value) || String(value).length > 500
          || typeof value !== (item.type === 'integer' ? 'number' : item.type) || typeof value === 'number' && (!Number.isFinite(value) || item.type === 'integer' && !Number.isInteger(value))
          || typeof label !== 'string' || !label || label.length > 500)
        || new Set(choices.map(option => option.label)).size !== choices.length
        || new Set(choices.map(option => option.value)).size !== choices.length)) return Promise.resolve(cancel());
      if (multiple && ['minItems', 'maxItems'].some(name => field[name] !== undefined && (!Number.isInteger(field[name]) || Number(field[name]) < 0 || Number(field[name]) > 32))) return Promise.resolve(cancel());
      const prompt = [typeof params.message === 'string' ? params.message.slice(0, 1000) : '',
        typeof field.title === 'string' ? field.title.slice(0, 200) : key,
        typeof field.description === 'string' ? field.description.slice(0, 1000) : ''].filter(Boolean).join('\n');
      const question: UserInputQuestion = { id: `${id}:${fields.length}`, prompt, optional: !required.includes(key),
        ...(choices ? { options: choices.map(({ label }) => ({ label })), allowCustom: false } : {}),
        ...(multiple ? { multiple: true } : {}),
        ...(field.default === undefined || multiple ? {} : { defaultAnswer: choices?.find(option => option.value === field.default)?.label ?? String(field.default).slice(0, 4000) }) };
      fields.push({ key, schema: field, choices, multiple, required: required.includes(key), question });
    }
    return new Promise<Record<string, unknown>>(resolve => {
      this.pending.push({ id, fields, resolve });
      if (this.pending.length === 1) this.show();
    });
  }

  resolve(command: ResolveUserInputCommand) {
    const pending = this.pending[0], owner = this.command;
    if (this.closed || !pending || command.requestId !== pending.id || command.runId !== this.runId
      || command.sessionId !== this.sessionId || command.partnerId !== owner.partnerId || command.conversationId !== owner.conversationId
      || command.clientMessageId !== owner.clientMessageId || command.connectionSource !== 'local_cli') throw new Error('USER_INPUT_NOT_PENDING');
    const decline = Object.keys(command.answers).length === 0;
    const content: Record<string, string | number | boolean | Array<string | number | boolean>> = {};
    if (!decline) {
      if (Object.keys(command.answers).some(key => !pending.fields.some(field => field.question.id === key))
        || Object.keys(command.customAnswers ?? {}).some(key => !pending.fields.some(field => field.question.id === key))) throw new Error('USER_INPUT_INVALID');
      for (const field of pending.fields) {
        const values = command.answers[field.question.id] ?? [];
        if (values.length === 0 || values.length === 1 && values[0] === '') {
          if (field.required) throw new Error('USER_INPUT_INVALID');
          continue;
        }
        if (field.multiple) {
          if (values.length > 32 || new Set(values).size !== values.length
            || typeof field.schema.minItems === 'number' && values.length < field.schema.minItems
            || typeof field.schema.maxItems === 'number' && values.length > field.schema.maxItems) throw new Error('USER_INPUT_INVALID');
          content[field.key] = values.map(value => {
            const choice = field.choices?.find(option => option.label === value);
            if (!choice) throw new Error('USER_INPUT_INVALID');
            return choice.value;
          });
          continue;
        }
        if (values.length !== 1 || values[0].length > 4000 || field.schema.type !== 'string' && !values[0].trim()) throw new Error('USER_INPUT_INVALID');
        const text = values[0], schema = field.schema;
        const value = field.choices ? field.choices.find(option => option.label === text)?.value : schema.type === 'string' ? text : Number(text);
        if (value === undefined || typeof value === 'number' && (!Number.isFinite(value) || schema.type === 'integer' && !Number.isInteger(value))
          || Array.isArray(schema.enum) && !schema.enum.includes(value)
          || typeof value === 'string' && (typeof schema.minLength === 'number' && value.length < schema.minLength || typeof schema.maxLength === 'number' && value.length > schema.maxLength)
          || typeof value === 'number' && (typeof schema.minimum === 'number' && value < schema.minimum || typeof schema.maximum === 'number' && value > schema.maximum)) throw new Error('USER_INPUT_INVALID');
        content[field.key] = value;
      }
    }
    this.pending.shift();
    this.emit({ type: 'user_input.resolved', requestId: pending.id, answers: command.answers, customAnswers: command.customAnswers });
    pending.resolve(decline ? { action: 'decline' } : { action: 'accept', content });
    this.show();
  }

  close() {
    this.closed = true;
    for (const pending of this.pending.splice(0)) {
      this.emit({ type: 'user_input.resolved', requestId: pending.id, answers: {} });
      pending.resolve(cancel());
    }
  }
  private show() {
    const pending = this.pending[0];
    if (pending && !this.closed) this.emit({ type: 'user_input.requested', requestId: pending.id, canDecline: true, questions: pending.fields.map(field => field.question) });
  }
}
