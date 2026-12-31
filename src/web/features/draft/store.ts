/**
 * Reactive draft store. Drafts live in memory and are mirrored to
 * sessionStorage (per session), so neither switching topics, SSE updates nor
 * a reload of the tab loses unsent reactions.
 */
import { createSignal } from "solid-js";
import type { TopicId } from "../../shared/api/types.ts";
import { EMPTY_DRAFT, EMPTY_TOPIC_DRAFT, withoutTopics, type Drafts, type TopicDraft } from "./model.ts";
import { parseDrafts } from "./persisted.ts";

const storageKey = (sessionId: string) => `gafol:drafts:${sessionId}`;

const load = (sessionId: string): Drafts => {
  try {
    return parseDrafts(sessionStorage.getItem(storageKey(sessionId)));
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
    get: (id: TopicId): TopicDraft => drafts()[id] ?? EMPTY_TOPIC_DRAFT,
    update: (id: TopicId, f: (d: TopicDraft) => TopicDraft) => {
      const current = drafts();
      write({ ...current, [id]: f(current[id] ?? EMPTY_TOPIC_DRAFT) });
    },
    /** Withdraw the edited reaction; added questions are removed one by one. */
    clearCurrent: (id: TopicId) => {
      const current = drafts();
      write({ ...current, [id]: { ...(current[id] ?? EMPTY_TOPIC_DRAFT), current: EMPTY_DRAFT } });
    },
    clearMany: (ids: readonly TopicId[]) => write(withoutTopics(drafts(), ids)),
  };
};

export type DraftStore = ReturnType<typeof createDraftStore>;
