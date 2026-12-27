// Audio is saved here as it is recorded, in one-second pieces, and removed once the server has all of it.
import { dictationRate } from '@kitbox/shared';

export interface Recording {
  id: string;
  chatId: string;
  chatKey: string; // where the draft lives after a reload
  startedAt: number;
  samples: number; // saved so far
  cuts: number[]; // where finished passages end
  texts: string[]; // passages transcribed, in order
  closed: boolean; // no more audio is coming
  note?: string; // why it stopped, when the owner did not stop it
}
export interface RecordingStore {
  put(recording: Recording): Promise<void>;
  chunk(id: string, index: number, samples: Int16Array): Promise<void>;
  read(id: string, start: number, end: number): Promise<Int16Array>;
  list(): Promise<Recording[]>;
  remove(id: string): Promise<void>;
}
export const chunkSamples = dictationRate;

export function joinChunks(chunks: (Int16Array | undefined)[], start: number, end: number): Int16Array {
  const out = new Int16Array(end - start);
  const first = Math.floor(start / chunkSamples);
  chunks.forEach((chunk, index) => {
    if (!chunk) return;
    const at = (first + index) * chunkSamples;
    const from = Math.max(0, start - at), to = Math.min(chunk.length, end - at);
    if (to > from) out.set(chunk.subarray(from, to), at + from - start);
  });
  return out;
}

export function memoryStore(): RecordingStore {
  const recordings = new Map<string, Recording>();
  const chunks = new Map<string, Int16Array>();
  return {
    async put(recording) { recordings.set(recording.id, structuredClone(recording)); },
    async chunk(id, index, samples) { chunks.set(`${id}/${index}`, samples.slice()); },
    async read(id, start, end) {
      const found = [];
      for (let index = Math.floor(start / chunkSamples); index * chunkSamples < end; index++) found.push(chunks.get(`${id}/${index}`));
      return joinChunks(found, start, end);
    },
    async list() { return [...recordings.values()].map(item => structuredClone(item)).sort((a, b) => a.startedAt - b.startedAt); },
    async remove(id) {
      recordings.delete(id);
      for (const key of [...chunks.keys()]) if (key.startsWith(`${id}/`)) chunks.delete(key);
    },
  };
}

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function browserRecordings(): Promise<RecordingStore> {
  const open = indexedDB.open('kitbox-dictation', 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('recordings', { keyPath: 'id' });
    open.result.createObjectStore('chunks');
  };
  const db = await done(open);
  // A write counts only once its transaction has committed.
  const write = (name: string, change: (store: IDBObjectStore) => void) => new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(name, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () => reject(transaction.error);
    change(transaction.objectStore(name));
  });
  const range = (id: string, from = 0, to = Number.MAX_SAFE_INTEGER) => IDBKeyRange.bound([id, from], [id, to]);
  return {
    put: recording => write('recordings', store => { store.put(recording); }),
    chunk: (id, index, samples) => write('chunks', store => { store.put(samples, [id, index]); }),
    async read(id, start, end) {
      const first = Math.floor(start / chunkSamples), last = Math.ceil(end / chunkSamples) - 1;
      const store = db.transaction('chunks').objectStore('chunks');
      const found = await Promise.all(Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => done(store.get([id, first + index]) as IDBRequest<Int16Array | undefined>)));
      return joinChunks(found, start, end);
    },
    async list() {
      const all = await done(db.transaction('recordings').objectStore('recordings').getAll() as IDBRequest<Recording[]>);
      return all.sort((a, b) => a.startedAt - b.startedAt);
    },
    async remove(id) {
      await write('chunks', store => { store.delete(range(id)); });
      await write('recordings', store => { store.delete(id); });
    },
  };
}
