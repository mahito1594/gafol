/** Presentation of topic statuses (icon, colour class, label). */
import type { Topic, TopicStatus } from "../../shared/api/types.ts";

export const STATUS_META: Record<TopicStatus, { icon: string; cls: string; label: string }> = {
  open: { icon: "●", cls: "st-open", label: "議論中" },
  investigating: { icon: "🔍", cls: "st-investigating", label: "調査中" },
  proposed: { icon: "◈", cls: "st-proposed", label: "提案中" },
  decided: { icon: "✓", cls: "st-decided", label: "決定" },
  deferred: { icon: "⏸", cls: "st-deferred", label: "保留" },
  resolved: { icon: "✓", cls: "st-resolved", label: "調査済" },
  rejected: { icon: "✕", cls: "st-rejected", label: "却下" },
};

/** Status as shown on a card: a decision also names the option, e.g. "決定：案A". */
export const statusText = (t: Topic): string =>
  `${STATUS_META[t.status].label}${t.decided_option !== null ? `：案${t.decided_option}` : ""}`;
