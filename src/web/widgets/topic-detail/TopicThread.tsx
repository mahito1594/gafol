/** Conversation thread of a topic: every entry, oldest first. */
import { createMemo, For, Show } from "solid-js";
import { ACTION_LABELS } from "../../features/draft/model.ts";
import type { AgentReplyEntry, HumanActionEntry, ThreadEntry } from "../../shared/api/types.ts";
import { MermaidDiagram } from "../../shared/ui/MermaidDiagram.tsx";

type Theme = "light" | "dark";

const Timestamp = (props: { value: string }) => (
  <span class="thread-time">{new Date(props.value).toLocaleString()}</span>
);

const HumanAction = (props: { entry: HumanActionEntry }) => (
  <div class="thread-entry human" data-kind="human_action">
    <div class="thread-meta">
      <span>あなた</span>
      <span class="mini-badge">
        {ACTION_LABELS[props.entry.action]}
        {props.entry.chosen_option ? `:${props.entry.chosen_option}` : ""}
      </span>
      <Timestamp value={props.entry.timestamp} />
    </div>
    <Show when={props.entry.comment}>{(comment) => <div class="thread-body">{comment()}</div>}</Show>
  </div>
);

const AgentReply = (props: { entry: AgentReplyEntry; theme: Theme }) => {
  // Every snapshot brings new entry objects. The memo compares the source
  // text, so an unchanged diagram is not rendered again.
  const mermaid = createMemo(() => props.entry.mermaid);
  return (
    <div class="thread-entry agent" data-kind="agent_reply">
      <div class="thread-meta">
        <span>エージェント</span>
        <Timestamp value={props.entry.timestamp} />
      </div>
      <div class="thread-body">{props.entry.body}</div>
      <Show when={mermaid()}>{(source) => <MermaidDiagram source={source()} theme={props.theme} />}</Show>
    </div>
  );
};

export const TopicThread = (props: { entries: readonly ThreadEntry[]; theme: Theme }) => (
  <div class="section" data-testid="thread">
    <div class="section-title">
      <span>会話スレッド</span>
      <span class="section-hint">全 {props.entries.length} 件・古い順</span>
    </div>
    <div class="thread">
      {/* The thread is append-only, so the position identifies an entry; seq does not. */}
      <For each={props.entries} keyed={false}>
        {(entry) => {
          const human = () => {
            const e = entry();
            return e.kind === "human_action" ? e : null;
          };
          const reply = () => {
            const e = entry();
            return e.kind === "agent_reply" ? e : null;
          };
          return (
            <>
              <Show when={human()}>{(e) => <HumanAction entry={e()} />}</Show>
              <Show when={reply()}>{(e) => <AgentReply entry={e()} theme={props.theme} />}</Show>
            </>
          );
        }}
      </For>
    </div>
  </div>
);
