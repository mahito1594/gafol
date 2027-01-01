/** Which agent replies the human has already seen, as pure functions. */
import * as v from "valibot";
import type { Topic } from "../../shared/api/types.ts";

/** Per topic id, the seq of the last thread entry that was on screen. */
export type Seen = Readonly<Record<string, number>>;

export const markSeen = (seen: Seen, topic: Topic): Seen => {
  const last = topic.thread.at(-1)?.seq ?? 0;
  return seen[topic.id] === last ? seen : { ...seen, [topic.id]: last };
};

/** Both records together: a topic counts as seen up to the later entry of the two. */
export const mergeSeen = (a: Seen, b: Seen): Seen => {
  const merged: Record<string, number> = { ...a };
  for (const [id, seq] of Object.entries(b)) merged[id] = Math.max(merged[id] ?? 0, seq);
  return merged;
};

/**
 * True if the agent replied since the topic was last open. A topic without a
 * record (e.g. the board is opened in another browser) counts as seen up to
 * the human's own last reaction.
 */
export const hasNewReply = (seen: Seen, topic: Topic): boolean => {
  const upTo = seen[topic.id] ?? topic.thread.findLast((e) => e.kind === "human_action")?.seq ?? 0;
  return topic.thread.some((e) => e.kind === "agent_reply" && e.seq > upTo);
};

const SeenSchema = v.record(v.string(), v.number());

/** Decode what an earlier page stored; anything malformed is dropped. */
export const parseSeen = (text: string | null): Seen => {
  try {
    const r = v.safeParse(SeenSchema, JSON.parse(text ?? "{}"));
    return r.success ? r.output : {};
  } catch {
    return {};
  }
};
