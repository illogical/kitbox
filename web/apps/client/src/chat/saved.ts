// What the Chat page keeps in this browser: each chat's draft, a message Hermes has not confirmed yet, and
// which chat was open. Nothing here is a Hermes ID; a ref can only be opened by the KitBox server.
import { chatDraftSchema, chatOutboxSchema, chatRefSchema } from '@kitbox/shared';
import type { ChatDraft, ChatOutbox } from '@kitbox/shared';

const prefix = 'kitbox.chat.v1.';
const lastKey = `${prefix}last`;
export const newChatKey = 'new';
export const maxDrafts = 20;

export type ChatStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export function browserStorage(): ChatStorage | undefined {
  if (typeof window === 'undefined') return undefined;
  try { return window.localStorage; } catch { return undefined; }
}

export function createSaved(storage: ChatStorage | undefined) {
  function read<T>(key: string, schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }): T | undefined {
    try {
      const raw = storage?.getItem(prefix + key);
      if (!raw) return undefined;
      const parsed = schema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : undefined;
    } catch { return undefined; }
  }
  const remove = (key: string) => { try { storage?.removeItem(prefix + key); } catch { /* nothing kept */ } };
  function drafts() {
    const found: { key: string; at: number }[] = [];
    try {
      for (let index = 0; index < (storage?.length ?? 0); index++) {
        const key = storage!.key(index);
        if (!key?.startsWith(`${prefix}draft.`)) continue;
        const name = key.slice(prefix.length);
        found.push({ key: name, at: read(name, chatDraftSchema)?.at ?? 0 });
      }
    } catch { /* unreadable storage holds no drafts */ }
    return found.sort((a, b) => a.at - b.at);
  }
  function write(key: string, value: unknown): boolean {
    if (!storage) return false;
    try { storage.setItem(prefix + key, JSON.stringify(value)); return true; } catch { return false; }
  }
  return {
    draft: (chat: string) => read(`draft.${chat}`, chatDraftSchema),
    // Returns false when this browser could not keep the draft, so the page can say so.
    // Another chat's draft is never deleted to make room for a big one.
    saveDraft(chat: string, draft: ChatDraft): boolean {
      if (!draft.text) { remove(`draft.${chat}`); return true; }
      if (!write(`draft.${chat}`, draft)) return false;
      const all = drafts().filter(item => item.key !== `draft.${chat}`);
      for (const old of all.slice(0, Math.max(0, all.length + 1 - maxDrafts))) remove(old.key);
      return true;
    },
    outbox: (chat: string) => read(`outbox.${chat}`, chatOutboxSchema),
    saveOutbox: (chat: string, value: ChatOutbox) => write(`outbox.${chat}`, value),
    clearOutbox: (chat: string) => remove(`outbox.${chat}`),
    last() {
      try {
        const parsed = chatRefSchema.safeParse(storage?.getItem(lastKey));
        return parsed.success ? parsed.data : undefined;
      } catch { return undefined; }
    },
    saveLast(ref: string | undefined) {
      try { if (ref) storage?.setItem(lastKey, ref); else storage?.removeItem(lastKey); } catch { /* opens a new chat next time */ }
    },
  };
}
export type Saved = ReturnType<typeof createSaved>;
