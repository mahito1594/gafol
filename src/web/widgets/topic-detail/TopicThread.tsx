/** Conversation thread of a topic: every entry, oldest first, then the unsent questions. */
import { createMemo, For, onSettled, Show } from "solid-js";
import { ACTION_LABELS, type Question } from "../../features/draft/model.ts";
import type { AgentReplyEntry, HumanActionEntry, ThreadEntry } from "../../shared/api/types.ts";
import { GrowingTextarea } from "../../shared/ui/GrowingTextarea.tsx";
import { isPlainEnter, isPlainEscape } from "../../shared/ui/keyboard.ts";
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

type QuestionHandlers = {
  readonly: boolean;
  /** Enter breaks the line, as in the message input. */
  narrow: boolean;
  /** A submission is under way: what it contains must not change. */
  sending: boolean;
  /** Without a text, starts editing. */
  onEdit: (id: number, text?: string) => void;
  onSave: (id: number) => void;
  onCancel: (id: number) => void;
  onRemove: (id: number) => void;
};

const UnsentQuestion = (props: QuestionHandlers & { question: Question }) => {
  let editor: HTMLTextAreaElement | undefined;
  let editButton: HTMLButtonElement | undefined;
  const id = () => props.question.id;
  const editing = () => !props.readonly && props.question.edit !== null;
  const blank = () => (props.question.edit ?? "").trim() === "";
  const start = () => {
    props.onEdit(id());
    onSettled(() => {
      editor?.focus();
      editor?.setSelectionRange(editor.value.length, editor.value.length);
    });
  };
  const save = () => {
    if (blank()) return;
    props.onSave(id());
    onSettled(() => editButton?.focus());
  };
  const cancel = () => {
    props.onCancel(id());
    onSettled(() => editButton?.focus());
  };
  return (
    <div class={["thread-entry human unsent", { editing: editing() }]} data-kind="unsent">
      <div class="thread-meta">
        <span>あなた</span>
        <span class="mini-badge">{ACTION_LABELS.question}</span>
        <span class="unsent-mark">{editing() ? "未送信・編集中" : "未送信"}</span>
        <Show when={!props.readonly && !editing()}>
          <button ref={(el) => (editButton = el)} class="link-btn" disabled={props.sending} onClick={start}>
            編集
          </button>
          <button class="link-btn" disabled={props.sending} onClick={() => props.onRemove(id())}>
            削除
          </button>
        </Show>
      </div>
      <Show when={editing()} fallback={<div class="thread-body">{props.question.comment}</div>}>
        <GrowingTextarea
          ref={(el) => (editor = el)}
          rows={2}
          label="未送信の質問を編集"
          value={props.question.edit ?? ""}
          onInput={(text) => props.onEdit(id(), text)}
          onKeyDown={(e) => {
            if (!props.narrow && isPlainEnter(e)) {
              e.preventDefault();
              save();
            } else if (isPlainEscape(e)) {
              e.preventDefault();
              cancel();
            }
          }}
        />
        <div class="edit-actions">
          <Show when={!props.narrow}>
            <span class="edit-hint">Enter で保存、Esc でキャンセル</span>
          </Show>
          <button class="btn small" onClick={cancel}>
            キャンセル
          </button>
          <button class="btn small" disabled={blank()} onClick={save}>
            保存
          </button>
        </div>
      </Show>
    </div>
  );
};

type Props = QuestionHandlers & {
  entries: readonly ThreadEntry[];
  questions: readonly Question[];
  theme: Theme;
};

export const TopicThread = (props: Props) => (
  <div class="section" data-testid="thread">
    <div class="section-title">
      <span>会話スレッド</span>
      <span class="section-hint">全 {props.entries.length} 件・古い順{props.questions.length > 0 ? `／未送信 ${props.questions.length} 件` : ""}</span>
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
      <For each={props.questions} keyed={(q) => q.id}>
        {(q) => (
          <UnsentQuestion
            question={q()}
            readonly={props.readonly}
            narrow={props.narrow}
            sending={props.sending}
            onEdit={props.onEdit}
            onSave={props.onSave}
            onCancel={props.onCancel}
            onRemove={props.onRemove}
          />
        )}
      </For>
    </div>
  </div>
);
