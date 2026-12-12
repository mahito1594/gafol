/** Left pane: active topics as a tree, then deferred topics below a divider. */
import { createMemo, For, Show } from "solid-js";
import { STATUS_META } from "../../entities/topic/status.ts";
import { treeRows, type TreeRow } from "../../entities/topic/tree.ts";
import { badgeLabel, isQueued, type Drafts } from "../../features/draft/model.ts";
import type { Topic, TopicId } from "../../shared/api/types.ts";

type Props = {
  topics: readonly Topic[];
  selectedId: TopicId | null;
  drafts: Drafts;
  onSelect: (id: TopicId) => void;
};

const Row = (props: { row: TreeRow; selected: boolean; drafts: Drafts; onSelect: (id: TopicId) => void }) => {
  const t = () => props.row.topic;
  const unverified = () => t().evidence.filter((e) => e.level === "unverified").length;
  const queued = () => {
    const d = props.drafts[t().id];
    return isQueued(d) ? d : undefined;
  };
  return (
    <div
      class={["topic-item", { child: props.row.depth > 0, selected: props.selected }]}
      style={{ "margin-left": `${Math.min(props.row.depth, 4) * 16}px` }}
      data-topic={t().id}
      onClick={() => props.onSelect(t().id)}
    >
      <span class={["status-icon", STATUS_META[t().status].cls]}>{STATUS_META[t().status].icon}</span>
      <div class="topic-meta">
        <div class="topic-top-line">
          <span class="topic-id">#{t().id}</span>
          <span class="topic-name">{t().title}</span>
        </div>
        <div class="mini-badges">
          <Show when={unverified() > 0}>
            <span class="mini-badge warn">未確認 {unverified()}</span>
          </Show>
          <Show when={t().status === "decided"}>
            <span class="mini-badge actor">
              {t().decided_option ? `案${t().decided_option}・` : ""}
              {t().actor}
            </span>
          </Show>
          <Show when={t().status === "resolved"}>
            <span class="mini-badge actor">調査済</span>
          </Show>
          <Show when={queued()}>
            {(d) => <span class="mini-badge queued">{badgeLabel(d())}</span>}
          </Show>
        </div>
      </div>
    </div>
  );
};

export const TopicTree = (props: Props) => {
  const active = createMemo(() => treeRows(props.topics.filter((t) => t.status !== "deferred")));
  const deferred = createMemo(() => treeRows(props.topics.filter((t) => t.status === "deferred")));
  return (
    <aside class="sidebar">
      <div class="lane-header">
        <span>論点</span>
        <span>{active().length}</span>
      </div>
      <For each={active()} fallback={<div class="empty-note">論点はまだありません</div>}>
        {(row) => (
          <Row row={row} selected={row.topic.id === props.selectedId} drafts={props.drafts} onSelect={props.onSelect} />
        )}
      </For>
      <Show when={deferred().length > 0}>
        <div class="divider" />
        <div class="lane-header" data-testid="deferred-lane">
          <span>保留 (Deferred)</span>
          <span>{deferred().length}</span>
        </div>
        <For each={deferred()}>
          {(row) => (
            <Row row={row} selected={row.topic.id === props.selectedId} drafts={props.drafts} onSelect={props.onSelect} />
          )}
        </For>
      </Show>
    </aside>
  );
};
