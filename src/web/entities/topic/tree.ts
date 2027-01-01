/** Order of topics on the board: parents before children, registration order among siblings. */
import type { Topic, TopicId } from "../../shared/api/types.ts";

/** Depth-first order of `topics`. A topic whose parent is not in the list counts as a root. */
export const treeOrder = (topics: readonly Topic[]): Topic[] => {
  const ids = new Set<TopicId>(topics.map((t) => t.id));
  const children = new Map<TopicId | null, Topic[]>();
  for (const t of topics) {
    const key = t.parent_id && ids.has(t.parent_id) ? t.parent_id : null;
    children.set(key, [...(children.get(key) ?? []), t]);
  }
  const visit = (parent: TopicId | null): Topic[] =>
    (children.get(parent) ?? []).flatMap((t) => [t, ...visit(t.id)]);
  return visit(null);
};
