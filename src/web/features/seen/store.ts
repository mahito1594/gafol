/** Reactive record of seen replies, kept in localStorage per session so that it outlives the tab. */
import { createSignal } from "solid-js";
import type { Topic } from "../../shared/api/types.ts";
import { hasNewReply, markSeen, parseSeen, type Seen } from "./model.ts";

const storageKey = (sessionId: string) => `gafol:seen:${sessionId}`;

export const createSeenStore = () => {
  const [seen, setSeen] = createSignal<Seen>({});
  let current: Seen = {};
  let loadedFor: string | undefined;

  return {
    /** Load the record once the session id is known (call from an event/settled context). */
    hydrate: (sessionId: string) => {
      if (loadedFor === sessionId) return;
      loadedFor = sessionId;
      current = parseSeen(localStorage.getItem(storageKey(sessionId)));
      setSeen(current);
    },
    /** The topic's thread is on screen. */
    mark: (topic: Topic) => {
      const next = markSeen(current, topic);
      if (next === current || loadedFor === undefined) return;
      current = next;
      setSeen(next);
      localStorage.setItem(storageKey(loadedFor), JSON.stringify(next));
    },
    hasNewReply: (topic: Topic) => hasNewReply(seen(), topic),
  };
};
