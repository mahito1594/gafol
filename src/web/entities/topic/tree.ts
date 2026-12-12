/** Ordering topics for the sidebar: parents before children, registration order among siblings. */
import type { Topic, TopicId } from "../../shared/api/types.ts";

export type TreeRow = { readonly topic: Topic; readonly depth: number };

/**
 * Depth-first order of `topics`. A topic whose parent is not in the list
 * (e.g. the parent was deferred into the other group) starts a new root.
 */
export const treeRows = (topics: readonly Topic[]): TreeRow[] => {
  const ids = new Set<TopicId>(topics.map((t) => t.id));
  const children = new Map<TopicId | null, Topic[]>();
  for (const t of topics) {
    const key = t.parent_id && ids.has(t.parent_id) ? t.parent_id : null;
    children.set(key, [...(children.get(key) ?? []), t]);
  }
  const rows: TreeRow[] = [];
  const visit = (parent: TopicId | null, depth: number) => {
    for (const t of children.get(parent) ?? []) {
      rows.push({ topic: t, depth });
      visit(t.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
};
