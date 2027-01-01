import type { Progress } from '../components/chat/creation/creationSpec';

// The host stores only numeric progress or a bounded JSON snapshot, never executable source.
const storeName = 'progress';
let opening: Promise<IDBDatabase> | undefined;

function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('asterium.chat.creations', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); opening = undefined; };
      db.onclose = () => { opening = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  }).catch(error => { opening = undefined; throw error; });
}

async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = action(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

export async function loadCreationProgress(scope: string, slot: number, source: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const [conversation, message, segment] = JSON.parse(scope) as string[];
  const key = [conversation, message, segment, slot, digest];
  const saved: unknown = await transact('readonly', store => store.get(key));
  return { saved, save: (value: Progress | string) => transact('readwrite', store => store.put(value, key)) };
}

export async function deleteCreationProgress(conversationId: string) {
  if (typeof indexedDB === 'undefined') return;
  const range = IDBKeyRange.bound([conversationId], [conversationId, []]);
  await transact('readwrite', store => store.delete(range));
}
