/** Presentation of topic statuses (icon, colour class, label). */
import type { TopicStatus } from "../../shared/api/types.ts";

export const STATUS_META: Record<TopicStatus, { icon: string; cls: string; label: string }> = {
  open: { icon: "●", cls: "st-open", label: "Open" },
  investigating: { icon: "🔍", cls: "st-investigating", label: "調査中" },
  proposed: { icon: "◈", cls: "st-proposed", label: "AI 提案" },
  decided: { icon: "✓", cls: "st-decided", label: "Decided" },
  deferred: { icon: "⏸", cls: "st-deferred", label: "保留" },
  resolved: { icon: "✓", cls: "st-resolved", label: "調査済" },
  rejected: { icon: "✕", cls: "st-rejected", label: "却下" },
};
