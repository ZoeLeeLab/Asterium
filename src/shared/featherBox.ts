import { z } from 'zod';

export const featherBoxText = z.string().refine(text => text.trim().length > 0);
export const FEATHER_BOX_NOTE_LIMIT = 1200;
const featherBoxId = z.string().min(1).max(256);
const categoryName = z.string().trim().min(1).max(32);
const featherBoxAuthor = z.object({ id: featherBoxId, name: z.string().trim().min(1).max(256) });
const noteText = z.string().max(FEATHER_BOX_NOTE_LIMIT).trim();

export const featherBoxSave = z.object({ text: featherBoxText, author: featherBoxAuthor });
export const featherBoxEntry = featherBoxSave.partial({ author: true }).extend({
  id: featherBoxId,
  categoryId: featherBoxId.optional(),
  savedAt: z.iso.datetime().optional(),
  note: noteText.optional(),
});
export const featherBoxNoteUpdate = z.object({ entryId: featherBoxId, note: noteText });
export const featherBoxEntryRemoval = z.object({ entryId: featherBoxId });
export const featherBoxCategory = z.object({ id: featherBoxId, name: categoryName });
export const featherBoxCategorization = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('create'), name: categoryName }),
  z.object({ kind: z.literal('rename'), categoryId: featherBoxId, name: categoryName }),
  z.object({ kind: z.literal('assign'), entryId: featherBoxId, categoryId: featherBoxId.nullable() }),
]);

export type FeatherBoxSave = z.infer<typeof featherBoxSave>;
export type FeatherBoxEntry = z.infer<typeof featherBoxEntry>;
export type FeatherBoxCategory = z.infer<typeof featherBoxCategory>;
export type FeatherBoxCategorization = z.infer<typeof featherBoxCategorization>;
export type FeatherBoxNoteUpdate = z.infer<typeof featherBoxNoteUpdate>;
export type FeatherBoxEntryRemoval = z.infer<typeof featherBoxEntryRemoval>;

export interface FeatherBoxSnapshot {
  entries: FeatherBoxEntry[];
  categories: FeatherBoxCategory[];
}

export interface AsteriumFeatherBoxApi {
  list(): Promise<FeatherBoxSnapshot>;
  add(input: FeatherBoxSave): Promise<void>;
  categorize(input: FeatherBoxCategorization): Promise<FeatherBoxSnapshot>;
  updateNote(input: FeatherBoxNoteUpdate): Promise<FeatherBoxSnapshot>;
  removeEntry(input: FeatherBoxEntryRemoval): Promise<FeatherBoxSnapshot>;
}
