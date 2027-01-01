/**
 * The start screen: every topic as a card, in columns by whose turn it is. A
 * narrow window shows one column at a time, and tabs with every column's count.
 */
import { createMemo, For, Show } from "solid-js";
import { STATUS_META, statusText } from "../../entities/topic/status.ts";
import { treeOrder } from "../../entities/topic/tree.ts";
import { awaitsAnswer, TURN_LABELS, TURN_SHORT_LABELS, turnOf, TURNS, type Turn } from "../../entities/topic/turn.ts";
import { badgeLabel, type Drafts } from "../../features/draft/model.ts";
import type { Topic, TopicId } from "../../shared/api/types.ts";

type Props = {
  topics: readonly Topic[];
  drafts: Drafts;
  hasNewReply: (topic: Topic) => boolean;
  /** The one column on a narrow window; null shows all of them. */
  tab: Turn | null;
  onTab: (turn: Turn) => void;
  onOpen: (id: TopicId) => void;
};

type CardProps = {
  topic: Topic;
  parent: Topic | undefined;
  unsent: string | null;
  newReply: boolean;
  onOpen: (id: TopicId) => void;
};

const Card = (props: CardProps) => {
  const unverified = () => props.topic.evidence.filter((e) => e.level === "unverified").length;
  // In the agent's column, waiting for an answer goes without saying.
  const awaiting = () => awaitsAnswer(props.topic) && turnOf(props.topic) !== "agent";
  return (
    <button type="button" class="card" data-topic={props.topic.id} onClick={() => props.onOpen(props.topic.id)}>
      <span class="card-top">
        <span class="topic-id">#{props.topic.id}</span>
        <span class={["card-status", STATUS_META[props.topic.status].cls]}>{statusText(props.topic)}</span>
      </span>
      <span class="card-title">{props.topic.title}</span>
      <Show when={props.parent}>
        {(p) => (
          <span class="card-parent">
            親：{p().id} {p().title}
          </span>
        )}
      </Show>
      <Show when={props.unsent !== null || props.newReply || awaiting() || unverified() > 0}>
        <span class="mini-badges">
          <Show when={props.unsent}>{(label) => <span class="mini-badge unsent">{label()}</span>}</Show>
          <Show when={props.newReply}>
            <span class="mini-badge new">新しい返信</span>
          </Show>
          <Show when={awaiting()}>
            <span class="mini-badge">質問に回答待ち</span>
          </Show>
          <Show when={unverified() > 0}>
            <span class="mini-badge warn">未確認の根拠 {unverified()}</span>
          </Show>
        </span>
      </Show>
    </button>
  );
};

export const TopicBoard = (props: Props) => {
  const ordered = createMemo(() => treeOrder(props.topics));
  const unsentOf = (t: Topic) => {
    const d = props.drafts[t.id];
    return d ? badgeLabel(d, t) : null;
  };
  const columns = (): readonly Turn[] => (props.tab === null ? TURNS : [props.tab]);
  return (
    <main class={["board", { tabbed: props.tab !== null }]}>
      <h1 class="visually-hidden">論点のボード</h1>
      <Show when={props.tab !== null}>
        <nav class="tabs" aria-label="表示する列">
          <For each={TURNS}>
            {(turn) => {
              const topics = () => props.topics.filter((t) => turnOf(t) === turn);
              return (
                <button
                  type="button"
                  class="tab"
                  data-tab={turn}
                  aria-current={props.tab === turn ? "true" : undefined}
                  onClick={() => props.onTab(turn)}
                >
                  <span>{TURN_SHORT_LABELS[turn]}</span>
                  <span class="tab-count">
                    {topics().length}
                    {/* The cards say which topic it is, but only the open tab shows its cards. */}
                    <Show when={topics().some(props.hasNewReply)}>
                      <span class="tab-new" />
                      <span class="visually-hidden">新しい返信あり</span>
                    </Show>
                  </span>
                </button>
              );
            }}
          </For>
        </nav>
      </Show>
      <For each={columns()}>
        {(turn) => {
          const topics = createMemo(() => ordered().filter((t) => turnOf(t) === turn));
          return (
            <section class="column" aria-labelledby={`column-${turn}`} data-column={turn}>
              <h2 class={["column-head", turn]} id={`column-${turn}`}>
                <span>{TURN_LABELS[turn]}</span>
                <span>{topics().length}</span>
              </h2>
              <div class="column-cards">
                {/* Keyed by id: a snapshot replaces every topic object, but a card keeps its focus. */}
                <For each={topics()} keyed={(t) => t.id} fallback={<div class="empty-note">なし</div>}>
                  {(t) => (
                    <Card
                      topic={t()}
                      parent={props.topics.find((p) => p.id === t().parent_id)}
                      unsent={unsentOf(t())}
                      newReply={props.hasNewReply(t())}
                      onOpen={props.onOpen}
                    />
                  )}
                </For>
              </div>
            </section>
          );
        }}
      </For>
    </main>
  );
};
