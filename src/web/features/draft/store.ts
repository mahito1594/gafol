/**
 * Reactive draft store. Drafts live in memory and are mirrored to
 * sessionStorage (per session), so neither switching topics, SSE updates nor
 * a reload of the tab loses unsent reactions.
 */
import { createSignal } from "solid-js";
import type { TopicId } from "../../shared/api/types.ts";
import { EMPTY_DRAFT, withoutTopics, type Draft, type Drafts } from "./model.ts";

const storageKey = (sessionId: string) => `gafol:drafts:${sessionId}`;

const load = (sessionId: string): Drafts => {
  try {
    const raw = sessionStorage.getItem(storageKey(sessionId));
    return raw ? (JSON.parse(raw) as Drafts) : {};
  } catch {
    return {};
  }
};

export const createDraftStore = (sessionId: () => string | undefined) => {
  const [drafts, setDrafts] = createSignal<Drafts>({});
  let loadedFor: string | undefined;

  const persist = (next: Drafts) => {
    const id = sessionId();
    if (id) sessionStorage.setItem(storageKey(id), JSON.stringify(next));
  };

  const write = (next: Drafts) => {
    setDrafts(next);
    persist(next);
  };

  return {
    drafts,
    /** Load persisted drafts once the session id is known (call from an event/settled context). */
    hydrate: (id: string) => {
      if (loadedFor === id) return;
      loadedFor = id;
      setDrafts(load(id));
    },
    get: (id: TopicId): Draft | undefined => drafts()[id],
    update: (id: TopicId, f: (d: Draft | undefined) => Draft) => {
      const current = drafts();
      write({ ...current, [id]: f(current[id]) });
    },
    clear: (id: TopicId) => write(withoutTopics(drafts(), [id])),
    clearMany: (ids: readonly TopicId[]) => write(withoutTopics(drafts(), ids)),
  };
};

export type DraftStore = ReturnType<typeof createDraftStore>;
export { EMPTY_DRAFT };
