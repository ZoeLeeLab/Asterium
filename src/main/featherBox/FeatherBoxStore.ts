import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { featherBoxCategory, featherBoxEntry, featherBoxText, type FeatherBoxCategorization, type FeatherBoxEntryRemoval, type FeatherBoxNoteUpdate, type FeatherBoxSave, type FeatherBoxSnapshot } from '../../shared/featherBox';
import { AtomicJsonStore, type AtomicJsonStorePath } from '../storage/AtomicJsonStore';

const featherBoxFile = z.object({
  entries: z.array(z.union([featherBoxEntry, featherBoxText])),
  categories: z.array(featherBoxCategory).optional(),
});

function defaultCategories() {
  return [
    { id: 'warm-moments', name: '温柔时刻' },
    { id: 'inspiration', name: '灵感与创作' },
    { id: 'growth', name: '成长记录' },
    { id: 'read-again', name: '想反复读' },
  ];
}

export class FeatherBoxStore {
  private readonly storage: AtomicJsonStore<FeatherBoxSnapshot>;

  constructor(filePath: AtomicJsonStorePath) {
    this.storage = new AtomicJsonStore({
      filePath,
      empty: () => ({ entries: [], categories: defaultCategories() }),
      decode: value => {
        const { entries, categories } = featherBoxFile.parse(value);
        return {
          entries: entries.map(entry => typeof entry === 'string'
            ? { id: createHash('sha256').update(entry).digest('hex'), text: entry }
            : entry),
          categories: categories ?? defaultCategories(),
        };
      },
      flush: true,
    });
  }

  list(): Promise<FeatherBoxSnapshot> { return this.storage.read(); }

  add(input: FeatherBoxSave): Promise<void> {
    return this.storage.runExclusive(async () => {
      const snapshot = await this.storage.readNow();
      if (snapshot.entries.some(entry => entry.text === input.text && entry.author?.id === input.author.id)) return;
      await this.storage.writeNow({ ...snapshot, entries: [{ id: randomUUID(), ...input, savedAt: new Date().toISOString() }, ...snapshot.entries] });
    });
  }

  categorize(input: FeatherBoxCategorization): Promise<FeatherBoxSnapshot> {
    return this.storage.runExclusive(async () => {
      const snapshot = await this.storage.readNow();
      if (input.kind === 'assign') {
        const entry = snapshot.entries.find(item => item.id === input.entryId);
        if (!entry || (input.categoryId && !snapshot.categories.some(category => category.id === input.categoryId))) {
          throw new Error('FEATHER_BOX_CATEGORY_TARGET_MISSING');
        }
        if (input.categoryId) entry.categoryId = input.categoryId;
        else delete entry.categoryId;
      } else {
        const category = input.kind === 'rename' ? snapshot.categories.find(item => item.id === input.categoryId) : undefined;
        if (input.kind === 'rename' && !category) throw new Error('FEATHER_BOX_CATEGORY_TARGET_MISSING');
        if (snapshot.categories.some(item => item.id !== category?.id && item.name.toLowerCase() === input.name.toLowerCase())) {
          throw new Error('FEATHER_BOX_CATEGORY_EXISTS');
        }
        if (category) {
          if (category.name === input.name) return snapshot;
          category.name = input.name;
        } else snapshot.categories.push({ id: randomUUID(), name: input.name });
      }
      await this.storage.writeNow(snapshot);
      return snapshot;
    });
  }

  updateNote({ entryId, note }: FeatherBoxNoteUpdate): Promise<FeatherBoxSnapshot> {
    return this.storage.runExclusive(async () => {
      const snapshot = await this.storage.readNow();
      const entry = snapshot.entries.find(item => item.id === entryId);
      if (!entry) throw new Error('FEATHER_BOX_ENTRY_MISSING');
      if ((entry.note ?? '') === note) return snapshot;
      if (note) entry.note = note;
      else delete entry.note;
      await this.storage.writeNow(snapshot);
      return snapshot;
    });
  }

  removeEntry({ entryId }: FeatherBoxEntryRemoval): Promise<FeatherBoxSnapshot> {
    return this.storage.runExclusive(async () => {
      const snapshot = await this.storage.readNow();
      const entries = snapshot.entries.filter(entry => entry.id !== entryId);
      if (entries.length === snapshot.entries.length) return snapshot;
      const updated = { ...snapshot, entries };
      await this.storage.writeNow(updated);
      return updated;
    });
  }
}
