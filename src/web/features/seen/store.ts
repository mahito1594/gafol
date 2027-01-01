/** Reactive record of seen replies, kept in localStorage per session so that it outlives the tab. */
import { createSignal } from "solid-js";
import type { Topic } from "../../shared/api/types.ts";
import { hasNewReply, markSeen, mergeSeen, parseSeen, type Seen } from "./model.ts";

const storageKey = (sessionId: string) => `gafol:seen:${sessionId}`;

// Storage may be unavailable or full. Then the record lasts only as long as
// the page; opening a topic or sending must not fail because of it.
const load = (sessionId: string): Seen => {
  try {
    return parseSeen(localStorage.getItem(storageKey(sessionId)));
  } catch {
    return {};
  }
};
const save = (sessionId: string, seen: Seen) => {
  try {
    localStorage.setItem(storageKey(sessionId), JSON.stringify(seen));
  } catch {
    // Kept in memory only.
  }
};

export const createSeenStore = () => {
  const [seen, setSeen] = createSignal<Seen>({});
  let current: Seen = {};
  let loadedFor: string | undefined;

  return {
    /** Load the record once the session id is known (call from an event/settled context). */
    hydrate: (sessionId: string) => {
      if (loadedFor === sessionId) return;
      loadedFor = sessionId;
      current = load(sessionId);
      setSeen(current);
    },
    /** The topic's thread is on screen. */
    mark: (topic: Topic) => {
      const next = markSeen(current, topic);
      if (next === current || loadedFor === undefined) return;
      // Another tab on the same session may have stored more since this one read it.
      current = mergeSeen(load(loadedFor), next);
      setSeen(current);
      save(loadedFor, current);
    },
    /** Take over what other tabs on the session record; returns the cleanup. */
    followOtherTabs: () => {
      const onStorage = (e: StorageEvent) => {
        if (loadedFor === undefined || e.key !== storageKey(loadedFor)) return;
        current = mergeSeen(current, parseSeen(e.newValue));
        setSeen(current);
      };
      window.addEventListener("storage", onStorage);
      return () => window.removeEventListener("storage", onStorage);
    },
    hasNewReply: (topic: Topic) => hasNewReply(seen(), topic),
  };
};
